import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { getEnv } from "./config/env.js";
import { correlationIdMiddleware } from "./common/middleware/correlation-id.js";
import { errorHandler } from "./common/middleware/error-handler.js";
import { logger } from "./common/utils/logger.js";
import { pingDatabase } from "./database/connection.js";
import { approvalsRouter } from "./modules/approvals/approvals.routes.js";
import { auditRouter } from "./modules/audit/audit.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { bidsRouter } from "./modules/bids/bids.routes.js";
import { documentsRouter } from "./modules/documents/documents.routes.js";
import { findingsRouter } from "./modules/findings/findings.routes.js";
import { intakeRouter } from "./modules/intake/intake.routes.js";
import { membershipsRouter } from "./modules/memberships/memberships.routes.js";
import { objectivesRouter } from "./modules/objectives/objectives.routes.js";
import { organizationsRouter } from "./modules/organizations/organizations.routes.js";
import { procurementRouter } from "./modules/procurement/procurement.routes.js";
import { projectsRouter } from "./modules/projects/projects.routes.js";
import { reportsRouter } from "./modules/reports/reports.routes.js";
import { vendorsRouter } from "./modules/vendors/vendors.routes.js";

/**
 * Constructs and configures the Express 5 Business API application with security
 * headers, CORS, rate limiting, correlation IDs, versioned /v1 routes, and error handling.
 */
export function createApp() {
  const env = getEnv();
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGINS.split(",").map((s) => s.trim()),
      credentials: true,
    }),
  );
  app.use(
    rateLimit({
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      limit: env.RATE_LIMIT_MAX,
      standardHeaders: true,
      legacyHeaders: false,
    }),
  );
  app.use(express.json({ limit: "2mb" }));
  app.use(correlationIdMiddleware);

  if (env.NODE_ENV !== "test") {
    app.use(pinoHttp({ logger }));
  }

  app.get("/health", async (_req, res) => {
    const dbOk = await pingDatabase();
    res.status(dbOk ? 200 : 503).json({
      status: dbOk ? "ok" : "degraded",
      service: "forge-api",
      database: dbOk ? "connected" : "disconnected",
    });
  });

  app.get("/v1/openapi.json", (_req, res) => {
    res.json({
      openapi: "3.1.0",
      info: {
        title: "Forge Business API",
        version: "1.0.0",
        description: "Autonomous construction procurement intelligence platform API",
      },
      paths: {
        "/health": { get: { summary: "Service health check" } },
        "/v1/auth/register": { post: { summary: "Register organization and admin" } },
        "/v1/auth/login": { post: { summary: "Authenticate user" } },
        "/v1/projects": { get: { summary: "List projects" }, post: { summary: "Create project" } },
        "/v1/projects/{projectId}/packages": { post: { summary: "Create procurement package" } },
        "/v1/projects/{projectId}/documents/upload-url": { post: { summary: "Request S3 upload slot" } },
        "/v1/documents/{documentId}/complete-upload": { post: { summary: "Verify and process upload" } },
        "/v1/objectives": { post: { summary: "Submit procurement objective" } },
        "/v1/objectives/{objectiveId}/execute": { post: { summary: "Execute objective workflow" } },
        "/v1/approvals/{approvalId}/decision": { post: { summary: "Record human approval decision" } },
        "/v1/objectives/{objectiveId}/reports": { post: { summary: "Generate PDF report" } },
      },
    });
  });

  // Versioned Business API routes
  app.use("/v1/auth", authRouter);
  app.use("/v1/organizations", organizationsRouter);
  app.use("/v1/memberships", membershipsRouter);
  app.use("/v1/projects", projectsRouter);
  app.use("/v1", procurementRouter);
  app.use("/v1/vendors", vendorsRouter);
  app.use("/v1", bidsRouter);
  app.use("/v1", documentsRouter);
  app.use("/v1", objectivesRouter);
  app.use("/v1", findingsRouter);
  app.use("/v1/intake", intakeRouter);
  app.use("/v1/approvals", approvalsRouter);
  app.use("/v1", reportsRouter);
  app.use("/v1/audit-logs", auditRouter);

  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Endpoint not found",
      },
    });
  });

  app.use(errorHandler);
  return app;
}
