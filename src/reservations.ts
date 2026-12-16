import type {
  CancelledReservation,
  CreateReservationOptions,
  Reservation,
  UpdateReservationOptions,
} from "./types.js";

/** @internal */
export type Send = (
  method: string,
  path: string,
  body?: unknown,
  once?: boolean,
) => Promise<unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Hold GPUs for a day, week or month: `zy.reservations`.
 *
 * Buying charges credits, so `create` and `update` are sent once and never retried. If one fails
 * with a network error, check `list()` before trying again.
 *
 * @example
 * ```ts
 * const r = await zy.reservations.create({ gpu_type: "l4", count: 1, term: "day" });
 * await zy.reservations.attach(r.id, "my-function");
 * ```
 */
export class Reservations {
  constructor(private readonly send: Send) {}

  /** Your reservations, active ones first. */
  async list(): Promise<Reservation[]> {
    const response = (await this.send("GET", "/v1/reservations")) as { data: Reservation[] };
    return response.data;
  }

  /** Reserve GPUs. The first period is charged from your credits now. */
  async create(options: CreateReservationOptions): Promise<Reservation> {
    return (await this.send("POST", "/v1/reservations", options, true)) as Reservation;
  }

  /** Change the number of GPUs or turn auto-renew on or off. */
  async update(id: string, options: UpdateReservationOptions): Promise<Reservation> {
    return (await this.send("PATCH", this.path(id), options, true)) as Reservation;
  }

  /** Release the GPUs at once. The result says how much was refunded. */
  async cancel(id: string): Promise<CancelledReservation> {
    return (await this.send("DELETE", this.path(id), undefined, true)) as CancelledReservation;
  }

  /** Run a function (name or ID) on the reserved GPUs. */
  async attach(id: string, fn: string): Promise<Reservation> {
    let functionId = fn;
    if (!UUID.test(fn)) {
      const found = await this.send("GET", `/v1/functions/${encodeURIComponent(fn)}`);
      functionId = (found as { id: string }).id;
    }
    return this.bind(id, functionId);
  }

  /** Stop running a function on the reserved GPUs. */
  async detach(id: string): Promise<Reservation> {
    return this.bind(id, null);
  }

  private async bind(id: string, functionId: string | null): Promise<Reservation> {
    const body = { function_id: functionId };
    return (await this.send("PUT", `${this.path(id)}/function`, body)) as Reservation;
  }

  private path(id: string): string {
    return `/v1/reservations/${encodeURIComponent(id)}`;
  }
}
