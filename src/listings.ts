/** Options for one call of a published API. */
export interface CallOptions {
  /** Makes sending the same call again safe: the first job is returned. */
  idempotencyKey?: string;
  /** Refuse the call if it could cost more, in millionths of a dollar. */
  maxPriceMicros?: number;
}

/** One call of a published API. Money is in millionths of a dollar. */
export interface CallJob {
  job_id: string;
  status: string;
  output?: Record<string, unknown> | null;
  error_code?: string | null;
  error_message?: string | null;
  max_price_micros: number;
  price_micros?: number | null;
}

export interface CallAccepted {
  job_id: string;
  max_price_micros: number;
}

/** @internal */
export type SendCall = (
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>,
  once?: boolean,
) => Promise<unknown>;

/**
 * Find and call APIs that others published: `zy.listings`.
 *
 * A call is paid from your credits, so it is sent once and never retried.
 *
 * @example
 * ```ts
 * const job = await zy.listings.call("zylora/transcribe", { url: "https://example.com/a.wav" });
 * console.log(job.output);
 * ```
 */
export class Listings {
  constructor(private readonly send: SendCall) {}

  /** Listings in the public directory. */
  async search(query?: string, category?: string): Promise<Record<string, unknown>[]> {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (category) params.set("category", category);
    const suffix = params.size ? `?${params.toString()}` : "";
    const found = await this.send("GET", `/v1/catalogue${suffix}`);
    return (found as { data: Record<string, unknown>[] }).data;
  }

  /** Call `creator/name` and wait. A long run comes back still `running`. */
  async call(listing: string, input: object, options?: CallOptions): Promise<CallJob> {
    const path = `/v1/run/${address(listing)}/sync`;
    return (await this.send("POST", path, input, headers(options), true)) as CallJob;
  }

  /** Queue a call of `creator/name`; read it later with `job()`. */
  async start(listing: string, input: object, options?: CallOptions): Promise<CallAccepted> {
    const path = `/v1/run/${address(listing)}`;
    return (await this.send("POST", path, input, headers(options), true)) as CallAccepted;
  }

  /** The state and result of a call. */
  async job(id: string): Promise<CallJob> {
    return (await this.send("GET", `/v1/run/jobs/${encodeURIComponent(id)}`)) as CallJob;
  }
}

function address(listing: string): string {
  const parts = listing.split("/");
  if (parts.length !== 2 || parts.some((p) => !p || p === "." || p === "..")) {
    throw new TypeError(`write the listing as creator/name, not "${listing}"`);
  }
  return parts.map(encodeURIComponent).join("/");
}

function headers(options?: CallOptions): Record<string, string> {
  const result: Record<string, string> = {};
  if (options?.idempotencyKey) result["Idempotency-Key"] = options.idempotencyKey;
  if (options?.maxPriceMicros !== undefined) {
    result["X-Max-Price-Micros"] = String(options.maxPriceMicros);
  }
  return result;
}
