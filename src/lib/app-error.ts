export type AppErrorCode =
  | "unauthorized"
  | "expired_session"
  | "forbidden"
  | "not_found"
  | "subscription_required"
  | "quota_exceeded"
  | "rate_limited"
  | "validation_error"
  | "conflict"
  | "internal_error";

const STATUS: Record<AppErrorCode, number> = {
  unauthorized: 401,
  expired_session: 401,
  forbidden: 403,
  not_found: 404,
  subscription_required: 402,
  quota_exceeded: 429,
  rate_limited: 429,
  validation_error: 400,
  conflict: 409,
  internal_error: 500,
};

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: AppErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
    this.status = STATUS[code];
  }
}

export function publicError(error: unknown): AppError {
  return error instanceof AppError
    ? error
    : new AppError("internal_error", "The request could not be completed.");
}
