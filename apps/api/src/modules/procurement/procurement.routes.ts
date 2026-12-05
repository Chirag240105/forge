import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { assertProjectAccess, authenticate, requireRoles } from "../../common/middleware/auth.js";
import { validateRequest } from "../../common/middleware/validate.js";
import { BadRequestError, NotFoundError } from "../../common/errors/app-error.js";
import { getDb } from "../../database/connection.js";
import type { ProcurementPackageDoc, ProjectDoc } from "../../database/models/documents.js";
import { recordAuditEvent } from "../audit/audit.service.js";

const criterionSchema = z.object({
  key: z.string().min(1),
  weight: z.number().min(0).max(1),
});

const createPackageSchema = z.object({
  name: z.string().min(2).max(150),
  packageType: z.string().min(2).max(80).default("SWITCHGEAR"),
  scope: z.string().min(2).max(4000),
  currency: z.string().length(3).default("USD"),
  requiredOnSiteDate: z.string().datetime().optional(),
  evaluationCriteria: z
    .array(criterionSchema)
    .min(1)
    .default([
      { key: "technical_compliance", weight: 0.45 },
      { key: "evaluated_price", weight: 0.35 },
      { key: "delivery_risk", weight: 0.2 },
    ]),
});

const updatePackageSchema = z.object({
  name: z.string().min(2).max(150).optional(),
  scope: z.string().min(2).max(4000).optional(),
  requiredOnSiteDate: z.string().datetime().nullable().optional(),
  status: z.enum(["DRAFT", "OPEN", "EVALUATING", "AWARDED", "CLOSED"]).optional(),
  evaluationCriteria: z.array(criterionSchema).min(1).optional(),
});

/**
 * Validates that weighted evaluation criteria sum to 1.0 before saving a package.
 */
function validateCriteriaWeights(criteria: Array<{ key: string; weight: number }>): void {
  const sum = criteria.reduce((acc, c) => acc + c.weight, 0);
  if (Math.abs(sum - 1) > 0.001) {
    throw new BadRequestError(`Evaluation criteria weights must sum to 1.0 (got ${sum.toFixed(4)})`);
  }
}

export const procurementRouter = Router();

procurementRouter.post(
  "/projects/:projectId/packages",
  authenticate,
  requireRoles("ORG_ADMIN", "PROJECT_MANAGER", "PROCUREMENT_MANAGER"),
  validateRequest({ body: createPackageSchema }),
  async (req, res) => {
    const projectId = req.params.projectId as string;
    if (!ObjectId.isValid(projectId)) {
      throw new BadRequestError("Invalid projectId");
    }
    const pid = new ObjectId(projectId);
    const principal = req.principal!;
    assertProjectAccess(principal, pid);

    const db = getDb();
    const project = await db
      .collection<ProjectDoc>("projects")
      .findOne({ _id: pid, organizationId: principal.organizationId });
    if (!project) {
      throw new NotFoundError("Project not found");
    }

    validateCriteriaWeights(req.body.evaluationCriteria);

    const now = new Date();
    const pkg: ProcurementPackageDoc = {
      _id: new ObjectId(),
      organizationId: principal.organizationId,
      projectId: pid,
      name: req.body.name.trim(),
      packageType: req.body.packageType.trim().toUpperCase(),
      scope: req.body.scope.trim(),
      currency: req.body.currency.toUpperCase(),
      requiredOnSiteDate: req.body.requiredOnSiteDate ? new Date(req.body.requiredOnSiteDate) : null,
      evaluationCriteria: req.body.evaluationCriteria,
      status: "OPEN",
      createdBy: principal.userId,
      createdAt: now,
      updatedAt: now,
    };

    await db.collection<ProcurementPackageDoc>("procurementPackages").insertOne(pkg);

    await recordAuditEvent({
      organizationId: principal.organizationId,
      actorType: "USER",
      actorId: principal.userId.toHexString(),
      action: "PROCUREMENT_PACKAGE_CREATED",
      resourceType: "PROCUREMENT_PACKAGE",
      resourceId: pkg._id.toHexString(),
      projectId: pid,
      correlationId: req.correlationId,
      metadata: { packageType: pkg.packageType },
    });

    res.status(201).json(pkg);
  },
);

procurementRouter.get("/projects/:projectId/packages", authenticate, async (req, res) => {
  const projectId = req.params.projectId as string;
  if (!ObjectId.isValid(projectId)) {
    throw new BadRequestError("Invalid projectId");
  }
  const pid = new ObjectId(projectId);
  assertProjectAccess(req.principal!, pid);

  const items = await getDb()
    .collection<ProcurementPackageDoc>("procurementPackages")
    .find({ organizationId: req.principal!.organizationId, projectId: pid })
    .sort({ createdAt: -1 })
    .toArray();
  res.json({ items });
});

procurementRouter.get("/packages/:packageId", authenticate, async (req, res) => {
  const packageId = req.params.packageId as string;
  if (!ObjectId.isValid(packageId)) {
    throw new BadRequestError("Invalid packageId");
  }

  const pkg = await getDb()
    .collection<ProcurementPackageDoc>("procurementPackages")
    .findOne({ _id: new ObjectId(packageId), organizationId: req.principal!.organizationId });
  if (!pkg) {
    throw new NotFoundError("Procurement package not found");
  }
  assertProjectAccess(req.principal!, pkg.projectId);
  res.json(pkg);
});

procurementRouter.patch(
  "/packages/:packageId",
  authenticate,
  requireRoles("ORG_ADMIN", "PROJECT_MANAGER", "PROCUREMENT_MANAGER"),
  validateRequest({ body: updatePackageSchema }),
  async (req, res) => {
    const packageId = req.params.packageId as string;
    if (!ObjectId.isValid(packageId)) {
      throw new BadRequestError("Invalid packageId");
    }

    const db = getDb();
    const existing = await db
      .collection<ProcurementPackageDoc>("procurementPackages")
      .findOne({ _id: new ObjectId(packageId), organizationId: req.principal!.organizationId });
    if (!existing) {
      throw new NotFoundError("Procurement package not found");
    }
    assertProjectAccess(req.principal!, existing.projectId);

    if (req.body.evaluationCriteria) {
      validateCriteriaWeights(req.body.evaluationCriteria);
    }

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (req.body.name) updates.name = req.body.name.trim();
    if (req.body.scope) updates.scope = req.body.scope.trim();
    if (req.body.status) updates.status = req.body.status;
    if (req.body.evaluationCriteria) updates.evaluationCriteria = req.body.evaluationCriteria;
    if (req.body.requiredOnSiteDate !== undefined) {
      updates.requiredOnSiteDate = req.body.requiredOnSiteDate
        ? new Date(req.body.requiredOnSiteDate)
        : null;
    }

    const updated = await db
      .collection<ProcurementPackageDoc>("procurementPackages")
      .findOneAndUpdate(
        { _id: existing._id, organizationId: req.principal!.organizationId },
        { $set: updates },
        { returnDocument: "after" },
      );
    res.json(updated);
  },
);
