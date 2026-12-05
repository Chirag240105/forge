import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { AppError } from "../errors/app-error.js";
import { logger } from "../utils/logger.js";

/**
 * Central Express 5 error handler. Converts typed AppErrors, Zod validation failures,
 * and MongoDB duplicate-key errors into consistent JSON responses without leaking stack traces.
 */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const correlationId = req.correlationId ?? "unknown";

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details ?? null,
        correlationId,
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed",
        details: err.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
        correlationId,
      },
    });
    return;
  }

  // Map MongoDB E11000 duplicate key errors to HTTP 409 Conflict instead of 500.
  if (typeof err === "object" && err !== null && "code" in err && (err as { code: number }).code === 11000) {
    res.status(409).json({
      error: {
        code: "DUPLICATE_RESOURCE",
        message: "A record with the same unique key already exists",
        details: null,
        correlationId,
      },
    });
    return;
  }

  logger.error({ err, correlationId, path: req.path }, "Unhandled API error");

  res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred",
      details: null,
      correlationId,
    },
  });
}
