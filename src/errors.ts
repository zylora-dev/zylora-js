import type { ErrorDetail } from "./types.js";

/** Base error class for all Zylora SDK errors. */
export class ZyloraError extends Error {
  readonly requestId: string | undefined;
  /** Stable error code from the API, such as `tier_limit` or `capacity_unavailable`. */
  code: string | undefined;
  /** What to do next, when the API has a suggestion. */
  hint: string | undefined;

  constructor(message: string, requestId?: string) {
    super(message);
    this.name = "ZyloraError";
    this.requestId = requestId;
  }
}

/** API key is missing or invalid (HTTP 401). */
export class AuthenticationError extends ZyloraError {
  constructor(message = "Invalid or missing API key", requestId?: string) {
    super(message, requestId);
    this.name = "AuthenticationError";
  }
}

/** Account has insufficient credits (HTTP 402). */
export class InsufficientCreditsError extends ZyloraError {
  constructor(
    message = "Insufficient credits — add credits at dash.zylora.dev/billing",
    requestId?: string,
  ) {
    super(message, requestId);
    this.name = "InsufficientCreditsError";
  }
}

/** Function not found (HTTP 404). */
export class FunctionNotFoundError extends ZyloraError {
  constructor(message = "Function not found", requestId?: string) {
    super(message, requestId);
    this.name = "FunctionNotFoundError";
  }
}

/** Rate limit exceeded (HTTP 429). */
export class RateLimitError extends ZyloraError {
  readonly retryAfter: number | undefined;

  constructor(message = "Rate limit exceeded", requestId?: string, retryAfter?: number) {
    super(message, requestId);
    this.name = "RateLimitError";
    this.retryAfter = retryAfter;
  }
}

/** Upstream GPU provider error (HTTP 502/503). */
export class ProviderError extends ZyloraError {
  constructor(message = "GPU provider error", requestId?: string) {
    super(message, requestId);
    this.name = "ProviderError";
  }
}

/** Invocation timed out (HTTP 408). */
export class TimeoutError extends ZyloraError {
  constructor(message = "Invocation timed out", requestId?: string) {
    super(message, requestId);
    this.name = "TimeoutError";
  }
}

/** Container build failed (HTTP 422). */
export class BuildError extends ZyloraError {
  constructor(message = "Function build failed", requestId?: string) {
    super(message, requestId);
    this.name = "BuildError";
  }
}

/** Validation error (HTTP 422). */
export class ValidationError extends ZyloraError {
  constructor(message = "Validation error", requestId?: string) {
    super(message, requestId);
    this.name = "ValidationError";
  }
}

/** No GPU capacity available (HTTP 503). */
export class NoCapacityError extends ZyloraError {
  constructor(message = "No GPU capacity available — try again shortly", requestId?: string) {
    super(message, requestId);
    this.name = "NoCapacityError";
  }
}

/** The plan does not include this: GPU, deploy mode, run length (code `tier_limit`). */
export class TierLimitError extends ZyloraError {
  constructor(message = "Not included in your plan", requestId?: string) {
    super(message, requestId);
    this.name = "TierLimitError";
  }
}

/** The function raised an error (`function_error`) or ran out of memory (`oom`). */
export class FunctionError extends ZyloraError {
  constructor(message = "Function error", requestId?: string) {
    super(message, requestId);
    this.name = "FunctionError";
  }
}

/**
 * Map an HTTP status code and optional error body to a typed SDK error.
 * The API's stable error code wins over the status.
 */
export function mapError(
  status: number,
  body: ErrorDetail | undefined,
  headers?: Headers,
): ZyloraError {
  const error = mapByStatusOrCode(status, body, headers);
  error.code = body?.code;
  error.hint = body?.hint;
  return error;
}

function mapByStatusOrCode(
  status: number,
  body: ErrorDetail | undefined,
  headers?: Headers,
): ZyloraError {
  const message = body?.message;
  const requestId = body?.request_id;

  switch (body?.code) {
    case "capacity_unavailable":
      return new NoCapacityError(message, requestId);
    case "tier_limit":
      return new TierLimitError(message, requestId);
    case "bootstrap_failed":
    case "provider_error":
      return new ProviderError(message, requestId);
    case "function_error":
    case "oom":
      return new FunctionError(message, requestId);
    case "timeout":
      return new TimeoutError(message, requestId);
    case "build_failed":
      return new BuildError(message, requestId);
    case "insufficient_credits":
      return new InsufficientCreditsError(message, requestId);
    default:
      break;
  }

  switch (status) {
    case 401:
      return new AuthenticationError(message, requestId);
    case 402:
      return new InsufficientCreditsError(message, requestId);
    case 404:
      return new FunctionNotFoundError(message, requestId);
    case 408:
      return new TimeoutError(message, requestId);
    case 422:
      return new ValidationError(message, requestId);
    case 429: {
      const retryAfter = headers?.get("retry-after");
      return new RateLimitError(
        message,
        requestId,
        retryAfter != null ? parseInt(retryAfter, 10) : undefined,
      );
    }
    case 503:
      return new NoCapacityError(message, requestId);
    default:
      return new ZyloraError(
        message ?? `Request failed with status ${status}`,
        requestId,
      );
  }
}
