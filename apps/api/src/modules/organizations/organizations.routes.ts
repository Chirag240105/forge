import { Router } from "express";
import { z } from "zod";
import { authenticate, requireRoles } from "../../common/middleware/auth.js";
import { validateRequest } from "../../common/middleware/validate.js";
import { NotFoundError } from "../../common/errors/app-error.js";
import { getDb } from "../../database/connection.js";
import type { OrganizationDoc } from "../../database/models/documents.js";
import { recordAuditEvent } from "../audit/audit.service.js";

const updateOrgSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  settings: z
    .object({
      defaultCurrency: z.string().length(3).optional(),
      timezone: z.string().min(1).optional(),
      retentionDays: z.number().int().min(30).max(3650).optional(),
    })
    .optional(),
});

export const organizationsRouter = Router();

organizationsRouter.get("/current", authenticate, async (req, res) => {
  const db = getDb();
  const org = await db
    .collection<OrganizationDoc>("organizations")
    .findOne({ _id: req.principal!.organizationId });
  if (!org) {
    throw new NotFoundError("Organization not found");
  }
  res.json(org);
});

organizationsRouter.patch(
  "/current",
  authenticate,
  requireRoles("ORG_ADMIN"),
  validateRequest({ body: updateOrgSchema }),
  async (req, res) => {
    const db = getDb();
    const principal = req.principal!;
    const existing = await db
      .collection<OrganizationDoc>("organizations")
      .findOne({ _id: principal.organizationId });
    if (!existing) {
      throw new NotFoundError("Organization not found");
    }

    const updatedSettings = {
      ...existing.settings,
      ...(req.body.settings ?? {}),
    };

    const updated = await db.collection<OrganizationDoc>("organizations").findOneAndUpdate(
      { _id: principal.organizationId },
      {
        $set: {
          ...(req.body.name ? { name: req.body.name } : {}),
          settings: updatedSettings,
          updatedAt: new Date(),
        },
      },
      { returnDocument: "after" },
    );

    await recordAuditEvent({
      organizationId: principal.organizationId,
      actorType: "USER",
      actorId: principal.userId.toHexString(),
      action: "ORGANIZATION_UPDATED",
      resourceType: "ORGANIZATION",
      resourceId: principal.organizationId.toHexString(),
      correlationId: req.correlationId,
    });

    res.json(updated);
  },
);
