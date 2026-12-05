import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { assertProjectAccess, authenticate, requireRoles } from "../../common/middleware/auth.js";
import { validateRequest } from "../../common/middleware/validate.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../common/errors/app-error.js";
import { getDb } from "../../database/connection.js";
import type { ApprovalDoc, ObjectiveDoc } from "../../database/models/documents.js";
import { recordAuditEvent } from "../audit/audit.service.js";

const decisionSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED", "CHANGES_REQUESTED"]),
  comments: z.string().max(2000).optional(),
});

/**
 * Human review and approval routes: records approver decisions with optimistic
 * concurrency and transitions the parent objective to COMPLETED or NEEDS_ATTENTION.
 */
export const approvalsRouter = Router();

approvalsRouter.get("/", authenticate, async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const filter: Record<string, unknown> = {
    organizationId: req.principal!.organizationId,
  };
  if (status) {
    filter.status = status;
  }
  const items = await getDb()
    .collection<ApprovalDoc>("approvals")
    .find(filter)
    .sort({ requestedAt: -1 })
    .toArray();
  res.json({ items });
});

approvalsRouter.post(
  "/:approvalId/decision",
  authenticate,
  requireRoles("ORG_ADMIN", "APPROVER", "PROJECT_MANAGER"),
  validateRequest({ body: decisionSchema }),
  async (req, res) => {
    const approvalId = req.params.approvalId as string;
    if (!ObjectId.isValid(approvalId)) {
      throw new BadRequestError("Invalid approvalId");
    }
    const db = getDb();
    const principal = req.principal!;

    const existing = await db
      .collection<ApprovalDoc>("approvals")
      .findOne({ _id: new ObjectId(approvalId), organizationId: principal.organizationId });
    if (!existing) {
      throw new NotFoundError("Approval request not found");
    }
    assertProjectAccess(principal, existing.projectId);

    if (existing.status !== "PENDING") {
      throw new ConflictError(`Approval has already been decided (${existing.status})`);
    }

    const now = new Date();
    const updated = await db.collection<ApprovalDoc>("approvals").findOneAndUpdate(
      {
        _id: existing._id,
        organizationId: principal.organizationId,
        version: existing.version,
      },
      {
        $set: {
          status: req.body.decision,
          decision: req.body.decision,
          comments: req.body.comments ?? null,
          decidedBy: principal.userId,
          decidedAt: now,
        },
        $inc: { version: 1 },
      },
      { returnDocument: "after" },
    );

    if (!updated) {
      throw new ConflictError("Approval was updated concurrently");
    }

    const nextObjectiveStatus =
      req.body.decision === "APPROVED" ? "COMPLETED" : "NEEDS_ATTENTION";

    await db.collection<ObjectiveDoc>("objectives").updateOne(
      { _id: existing.objectiveId, organizationId: principal.organizationId },
      {
        $set: { status: nextObjectiveStatus, updatedAt: now },
        $inc: { version: 1 },
      },
    );

    await recordAuditEvent({
      organizationId: principal.organizationId,
      actorType: "USER",
      actorId: principal.userId.toHexString(),
      action: `APPROVAL_${req.body.decision}`,
      resourceType: "APPROVAL",
      resourceId: existing._id.toHexString(),
      projectId: existing.projectId,
      correlationId: req.correlationId,
      metadata: {
        objectiveId: existing.objectiveId.toHexString(),
        comments: req.body.comments ?? null,
      },
    });

    res.json(updated);
  },
);
