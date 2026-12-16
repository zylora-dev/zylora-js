import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Zylora } from "../src/client.js";

const FUNCTION_ID = "01970000-0000-7000-8000-000000000001";

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("reservations", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;
  const zy = new Zylora({ apiKey: "zy_test_key" });

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it("does not send a failed purchase again", async () => {
    fetchSpy.mockResolvedValue(reply(500, {}));
    await expect(
      zy.reservations.create({ gpu_type: "l4", count: 1, term: "day" }),
    ).rejects.toThrow();
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("looks a function up by name before attaching it", async () => {
    fetchSpy
      .mockResolvedValueOnce(reply(200, { id: FUNCTION_ID }))
      .mockResolvedValueOnce(reply(200, { id: "r1", function_id: FUNCTION_ID }));
    await zy.reservations.attach("r1", "embed");
    const [url, init] = fetchSpy.mock.calls[1]!;
    expect(url).toBe("https://api.zylora.dev/v1/reservations/r1/function");
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(init?.body as string)).toEqual({ function_id: FUNCTION_ID });
  });
});
