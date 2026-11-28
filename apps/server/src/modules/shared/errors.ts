/**
 * Every error that reaches a user carries a plain-language message and, where possible, a next step.
 * `status` maps to HTTP. `code` is stable for API clients (OpenAI-style error.type/code).
 */
export type ErrorCode =
  | "invalid_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "insufficient_resources"
  | "unavailable"
  | "internal";

const STATUS: Record<ErrorCode, number> = {
  invalid_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  insufficient_resources: 507,
  unavailable: 503,
  internal: 500,
};

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly options: { nextStep?: string; detail?: string; retryAfterSeconds?: number; cause?: unknown } = {},
  ) {
    super(message, options.cause ? { cause: options.cause } : undefined);
    this.status = STATUS[code];
  }

  static invalid(message: string, nextStep?: string) {
    return new AppError("invalid_request", message, nextStep ? { nextStep } : {});
  }
  static unauthorized(message = "Sign in to continue.") {
    return new AppError("unauthorized", message);
  }
  static forbidden(message = "Your account doesn't have permission to do that.") {
    return new AppError("forbidden", message);
  }
  static notFound(what: string) {
    return new AppError("not_found", `${what} was not found.`);
  }
  static conflict(message: string, nextStep?: string) {
    return new AppError("conflict", message, nextStep ? { nextStep } : {});
  }
  static unavailable(message: string, nextStep?: string) {
    return new AppError("unavailable", message, nextStep ? { nextStep } : {});
  }

  toJSON() {
    return {
      error: {
        type: this.code,
        code: this.code,
        message: this.message,
        ...(this.options.nextStep ? { next_step: this.options.nextStep } : {}),
      },
    };
  }
}

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError;
}
