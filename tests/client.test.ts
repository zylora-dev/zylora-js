import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import pkg from "../package.json";
import { Zylora } from "../src/client.js";
import { AuthenticationError, FunctionNotFoundError, ZyloraError } from "../src/errors.js";

// Helper to create mock Response objects
function mockResponse(status: number, body: unknown, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText: status === 200 ? "OK" : "Error",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
  });
}

describe("Zylora client", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it("invoke sends correct request", async () => {
    fetchSpy.mockResolvedValueOnce(
      mockResponse(200, {
        invocation_id: "019d0000-0000-7000-0000-000000000001",
        status: "completed",
        output: { embedding: [0.1, 0.2, 0.3] },
        duration_ms: 42,
        cost_cents: 1,
        gpu_type: "h100",
        cold_start: false,
      }),
    );

    const zy = new Zylora({ apiKey: "zy_test_key" });
    const result = await zy.invoke("embed-fn", { text: "hello" });

    expect(result).toEqual({ embedding: [0.1, 0.2, 0.3] });

    // Verify request details
    expect(fetchSpy).toHaveBeenCalledOnce();
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe("https://api.zylora.dev/v1/functions/embed-fn/invoke");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(JSON.stringify({ text: "hello" }));
    expect((init?.headers as Record<string, string>)["Authorization"]).toBe("Bearer zy_test_key");
  });

  it("invoke throws AuthenticationError on 401", async () => {
    fetchSpy.mockResolvedValueOnce(
      mockResponse(401, {
        error: { code: "auth_error", message: "Invalid API key", request_id: "req-1" },
      }),
    );

    const zy = new Zylora({ apiKey: "zy_bad_key" });
    await expect(zy.invoke("fn", {})).rejects.toThrow(AuthenticationError);
  });

  it("invoke throws FunctionNotFoundError on 404", async () => {
    fetchSpy.mockResolvedValueOnce(
      mockResponse(404, {
        error: { code: "not_found", message: "Function not found", request_id: "req-2" },
      }),
    );

    const zy = new Zylora({ apiKey: "zy_test" });
    await expect(zy.invoke("nonexistent", {})).rejects.toThrow(FunctionNotFoundError);
  });

  it("batch sends correct request shape", async () => {
    const batchBody = {
      results: [
        { index: 0, status: "completed", output: [0.1], error: null, duration_ms: 10, cost_cents: 1 },
        { index: 1, status: "completed", output: [0.2], error: null, duration_ms: 12, cost_cents: 1 },
      ],
      total_cost_cents: 2,
    };
    fetchSpy.mockResolvedValueOnce(mockResponse(200, batchBody));

    const zy = new Zylora({ apiKey: "zy_test" });
    const result = await zy.batch("embed-fn", [{ text: "a" }, { text: "b" }]);

    expect(result.results).toHaveLength(2);
    expect(result.total_cost_cents).toBe(2);

    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe("https://api.zylora.dev/v1/functions/embed-fn/map");
    const body = JSON.parse(init?.body as string) as { inputs: unknown[]; concurrency: number };
    expect(body.inputs).toHaveLength(2);
    expect(body.concurrency).toBe(10);
  });

  it("batch uses custom concurrency", async () => {
    fetchSpy.mockResolvedValueOnce(
      mockResponse(200, { results: [], total_cost_cents: 0 }),
    );

    const zy = new Zylora({ apiKey: "zy_test" });
    await zy.batch("fn", [{ a: 1 }], { concurrency: 50 });

    const body = JSON.parse(fetchSpy.mock.calls[0]![1]?.body as string) as { concurrency: number };
    expect(body.concurrency).toBe(50);
  });

  it("invokeAsync returns AsyncJob", async () => {
    fetchSpy.mockResolvedValueOnce(
      mockResponse(202, {
        job_id: "job-abc-123",
        status: "queued",
        created_at: "2026-04-10T14:30:00Z",
      }),
    );

    const zy = new Zylora({ apiKey: "zy_test" });
    const job = await zy.invokeAsync("embed-fn", { text: "hello" });

    expect(job.jobId).toBe("job-abc-123");

    // Now mock polling — first call returns running, second returns completed
    fetchSpy.mockResolvedValueOnce(
      mockResponse(200, {
        job_id: "job-abc-123",
        status: "running",
        output: null,
        error: null,
        duration_ms: null,
        cost_cents: null,
        completed_at: null,
      }),
    );
    fetchSpy.mockResolvedValueOnce(
      mockResponse(200, {
        job_id: "job-abc-123",
        status: "completed",
        output: { embedding: [0.1] },
        error: null,
        duration_ms: 200,
        cost_cents: 5,
        completed_at: "2026-04-10T14:30:02Z",
      }),
    );

    const result = await job.result(10_000, 10); // Short poll interval for test
    expect(result).toEqual({ embedding: [0.1] });
  });

  it("retries on 5xx errors", async () => {
    fetchSpy
      .mockResolvedValueOnce(mockResponse(500, { error: { code: "internal", message: "oops", request_id: "r1" } }))
      .mockResolvedValueOnce(mockResponse(200, {
        invocation_id: "019d0000-0000-7000-0000-000000000002",
        status: "completed",
        output: { ok: true },
        duration_ms: 1,
        cost_cents: 1,
        gpu_type: "h100",
        cold_start: false,
      }));

    const zy = new Zylora({ apiKey: "zy_test", maxRetries: 2 });
    const result = await zy.invoke("fn", {});

    expect(result).toEqual({ ok: true });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("sends SDK version header", async () => {
    fetchSpy.mockResolvedValueOnce(mockResponse(200, {
      invocation_id: "019d0000-0000-7000-0000-000000000003",
      status: "completed",
      output: {},
      duration_ms: 1,
      cost_cents: 1,
      gpu_type: "h100",
      cold_start: false,
    }));

    const zy = new Zylora({ apiKey: "zy_test" });
    await zy.invoke("fn", {});

    const headers = fetchSpy.mock.calls[0]![1]?.headers as Record<string, string>;
    expect(headers["X-SDK-Version"]).toBe(pkg.version);
    expect(headers["User-Agent"]).toContain("zylora-sdk-ts");
  });

  it("encodes function ID in URL", async () => {
    fetchSpy.mockResolvedValueOnce(mockResponse(200, {
      invocation_id: "019d0000-0000-7000-0000-000000000004",
      status: "completed",
      output: null,
      duration_ms: 1,
      cost_cents: 1,
      gpu_type: "h100",
      cold_start: false,
    }));

    const zy = new Zylora({ apiKey: "zy_test" });
    await zy.invoke("fn with spaces", {});

    const url = fetchSpy.mock.calls[0]![0] as string;
    expect(url).toContain("fn%20with%20spaces");
  });

  it("extracts retryAfter from 429 response headers", async () => {
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: { code: "rate_limit", message: "slow down", request_id: "r1" } }),
        { status: 429, headers: { "Content-Type": "application/json", "retry-after": "30" } },
      ),
    );

    const zy = new Zylora({ apiKey: "zy_test" });
    try {
      await zy.invoke("fn", {});
      expect.fail("should have thrown");
    } catch (err) {
      const { RateLimitError } = await import("../src/errors.js");
      expect(err).toBeInstanceOf(RateLimitError);
      expect((err as InstanceType<typeof RateLimitError>).retryAfter).toBe(30);
    }
  });
});

describe("stream", () => {
  const sse = (...events: [string, string][]): Response =>
    new Response(
      events.map(([name, data]) => `event: ${name}\ndata: ${data}\n\n`).join("") +
        "data: [DONE]\n\n",
    );
  const collect = async (response: Response): Promise<string[]> => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(response);
    try {
      const chunks: string[] = [];
      for await (const chunk of new Zylora({ apiKey: "zy_test_key" }).stream("fn")) {
        chunks.push(chunk);
      }
      return chunks;
    } finally {
      spy.mockRestore();
    }
  };

  it("yields the output and skips progress events", async () => {
    const chunks = await collect(
      sse(
        ["started", '{"status":"queued"}'],
        ["output", '{"status":"completed","output":{"answer":42}}'],
      ),
    );
    expect(chunks).toEqual(['{"answer":42}']);
  });

  it("throws when the run fails", async () => {
    await expect(
      collect(sse(["error", '{"status":"failed","code":"oom","error":"out of memory"}'])),
    ).rejects.toMatchObject({ code: "oom", message: "out of memory" });
  });
});
