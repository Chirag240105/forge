import type { NextFunction, Request, Response } from "express";
import type { ZodSchema } from "zod";

interface ValidationSchemas {
  body?: ZodSchema;
  query?: ZodSchema;
  params?: ZodSchema;
}

/**
 * Express middleware factory that validates route params, query strings, and JSON
 * bodies against Zod schemas before reaching the controller.
 */
export function validateRequest(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (schemas.params) {
      req.params = schemas.params.parse(req.params) as Request["params"];
    }
    if (schemas.query) {
      const parsedQuery = schemas.query.parse(req.query);
      // Express 5 defines req.query as a read-only getter on IncomingMessage; redefine it cleanly.
      Object.defineProperty(req, "query", {
        value: parsedQuery,
        configurable: true,
        enumerable: true,
        writable: true,
      });
    }
    if (schemas.body) {
      req.body = schemas.body.parse(req.body);
    }
    next();
  };
}
