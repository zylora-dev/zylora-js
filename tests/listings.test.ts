import { afterEach, describe, expect, it, vi } from "vitest";
import { Zylora } from "../src/index.js";

const zy = new Zylora({ apiKey: "zy_test_key", baseUrl: "https://api.zylora.dev" });
const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

afterEach(() => vi.unstubAllGlobals());

describe("listings", () => {
  it("sends a call with its limits", async () => {
    const fetch = vi.fn().mockResolvedValue(answer(200, { job_id: "j", status: "succeeded", max_price_micros: 1 }));
    vi.stubGlobal("fetch", fetch);
    const job = await zy.listings.call("asha/transcribe", { url: "x" }, { idempotencyKey: "once", maxPriceMicros: 5 });
    expect(job.status).toBe("succeeded");
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.zylora.dev/v1/run/asha/transcribe/sync");
    expect(init.headers).toMatchObject({ "Idempotency-Key": "once", "X-Max-Price-Micros": "5" });
  });

  it("does not repeat a failed send", async () => {
    const fetch = vi.fn().mockResolvedValue(answer(500, { error: { code: "internal", message: "x" } }));
    vi.stubGlobal("fetch", fetch);
    await expect(zy.listings.start("asha/transcribe", {})).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("refuses an address without two parts", async () => {
    for (const bad of ["transcribe", "a/b/c", "../x", "a/"]) {
      await expect(zy.listings.call(bad, {})).rejects.toThrow(TypeError);
    }
  });
});
