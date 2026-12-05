/**
 * Base operational error class mapped to structured JSON responses by errorHandler.
 * Keeps HTTP status codes and machine-readable error codes separate from internal stack traces.
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: number | string, message: string, details?: unknown) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = String(code);
    this.details = details;
    // Preserve clean stack trace pointing to the throw site rather than the constructor.
    Error.captureStackTrace(this, this.constructor);
  }
}

/** 400 Bad Request — malformed client input or invalid state parameters. */
export class BadRequestError extends AppError {
  constructor(message: string, details?: unknown, code = "BAD_REQUEST") {
    super(400, code, message, details);
  }
}

/** 401 Unauthorized — missing, expired, or invalid authentication credentials. */
export class UnauthorizedError extends AppError {
  constructor(message = "Authentication required", code = "UNAUTHORIZED") {
    super(401, code, message);
  }
}

/** 403 Forbidden — authenticated principal lacks the required role or project scope. */
export class ForbiddenError extends AppError {
  constructor(message = "Insufficient permissions", code = "FORBIDDEN") {
    super(403, code, message);
  }
}

/** 404 Not Found — resource does not exist or belongs to another tenant. */
export class NotFoundError extends AppError {
  constructor(message = "Resource not found", code = "NOT_FOUND") {
    super(404, code, message);
  }
}

/** 409 Conflict — duplicate unique key, invalid state transition, or optimistic concurrency mismatch. */
export class ConflictError extends AppError {
  constructor(message: string, details?: unknown, code = "CONFLICT") {
    super(409, code, message, details);
  }
}

/** 422 Unprocessable Entity — semantically invalid payload that passed basic syntax checks. */
export class ValidationError extends AppError {
  constructor(message: string, details?: unknown, code = "VALIDATION_ERROR") {
    super(422, code, message, details);
  }
}

/** 503 Service Unavailable — downstream AI service or storage dependency failed to respond. */
export class ServiceUnavailableError extends AppError {
  constructor(message = "Downstream service unavailable", code = "SERVICE_UNAVAILABLE") {
    super(503, code, message);
  }
}
