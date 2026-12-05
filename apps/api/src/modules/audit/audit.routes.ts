import { Router } from "express";
import { z } from "zod";
import { authenticate, requireRoles } from "../../common/middleware/auth.js";
import { validateRequest } from "../../common/middleware/validate.js";
import { listAuditLogs } from "./audit.service.js";

const querySchema = z.object({
  resourceType: z.string().optional(),
  resourceId: z.string().optional(),
  projectId: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const auditRouter = Router();

auditRouter.get(
  "/",
  authenticate,
  requireRoles("ORG_ADMIN", "APPROVER", "PROJECT_MANAGER"),
  validateRequest({ query: querySchema }),
  async (req, res) => {
    const query = req.query as unknown as z.infer<typeof querySchema>;
    const result = await listAuditLogs(req.principal!, query);
    res.json(result);
  },
);
