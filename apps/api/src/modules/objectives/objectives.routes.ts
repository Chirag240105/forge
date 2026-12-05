import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { assertProjectAccess, authenticate, requireRoles } from "../../common/middleware/auth.js";
import { validateRequest } from "../../common/middleware/validate.js";
import { BadRequestError, NotFoundError } from "../../common/errors/app-error.js";
import { getDb } from "../../database/connection.js";
import type { AgentRunDoc, ObjectiveDoc, TaskDoc } from "../../database/models/documents.js";
import { recordAuditEvent } from "../audit/audit.service.js";
import {
  assertObjectiveTransition,
  createObjective,
  executeObjectiveById,
} from "./objectives.service.js";

const createObjectiveSchema = z.object({
  projectId: z.string().min(1),
  packageId: z.string().min(1),
  title: z.string().min(3).max(200),
  rawRequest: z.string().min(10).max(5000),
  constraints: z.record(z.unknown()).optional(),
  idempotencyKey: z.string().min(1).max(128).optional(),
});

export const objectivesRouter = Router();

objectivesRouter.post(
  "/objectives",
  authenticate,
  requireRoles("ORG_ADMIN", "PROJECT_MANAGER", "PROCUREMENT_MANAGER"),
  validateRequest({ body: createObjectiveSchema }),
  async (req, res) => {
    const objective = await createObjective(req.principal!, {
      ...req.body,
      correlationId: req.correlationId,
    });
    res.status(202).json(objective);
  },
);

objectivesRouter.get("/projects/:projectId/objectives", authenticate, async (req, res) => {
  const projectId = req.params.projectId as string;
  if (!ObjectId.isValid(projectId)) {
    throw new BadRequestError("Invalid projectId");
  }
  const pid = new ObjectId(projectId);
  assertProjectAccess(req.principal!, pid);

  const items = await getDb()
    .collection<ObjectiveDoc>("objectives")
    .find({ organizationId: req.principal!.organizationId, projectId: pid })
    .sort({ createdAt: -1 })
    .toArray();
  res.json({ items });
});

objectivesRouter.get("/objectives/:objectiveId", authenticate, async (req, res) => {
  const objectiveId = req.params.objectiveId as string;
  if (!ObjectId.isValid(objectiveId)) {
    throw new BadRequestError("Invalid objectiveId");
  }
  const obj = await getDb()
    .collection<ObjectiveDoc>("objectives")
    .findOne({ _id: new ObjectId(objectiveId), organizationId: req.principal!.organizationId });
  if (!obj) {
    throw new NotFoundError("Objective not found");
  }
  assertProjectAccess(req.principal!, obj.projectId);
  res.json(obj);
});

objectivesRouter.get("/objectives/:objectiveId/execution", authenticate, async (req, res) => {
  const objectiveId = req.params.objectiveId as string;
  if (!ObjectId.isValid(objectiveId)) {
    throw new BadRequestError("Invalid objectiveId");
  }
  const db = getDb();
  const obj = await db
    .collection<ObjectiveDoc>("objectives")
    .findOne({ _id: new ObjectId(objectiveId), organizationId: req.principal!.organizationId });
  if (!obj) {
    throw new NotFoundError("Objective not found");
  }
  assertProjectAccess(req.principal!, obj.projectId);

  const [tasks, agentRuns] = await Promise.all([
    db
      .collection<TaskDoc>("tasks")
      .find({ organizationId: req.principal!.organizationId, objectiveId: obj._id })
      .toArray(),
    db
      .collection<AgentRunDoc>("agentRuns")
      .find({ organizationId: req.principal!.organizationId, objectiveId: obj._id })
      .sort({ startedAt: 1 })
      .toArray(),
  ]);

  res.json({
    objectiveId: obj._id.toHexString(),
    executionId: obj.executionId,
    status: obj.status,
    tasks,
    agentRuns,
  });
});

objectivesRouter.post(
  "/objectives/:objectiveId/execute",
  authenticate,
  requireRoles("ORG_ADMIN", "PROJECT_MANAGER", "PROCUREMENT_MANAGER"),
  async (req, res) => {
    const result = await executeObjectiveById(
      req.principal!,
      req.params.objectiveId as string,
      req.correlationId,
    );
    res.json(result);
  },
);

objectivesRouter.post(
  "/objectives/:objectiveId/cancel",
  authenticate,
  requireRoles("ORG_ADMIN", "PROJECT_MANAGER", "PROCUREMENT_MANAGER"),
  async (req, res) => {
    const objectiveId = req.params.objectiveId as string;
    if (!ObjectId.isValid(objectiveId)) {
      throw new BadRequestError("Invalid objectiveId");
    }
    const db = getDb();
    const obj = await db
      .collection<ObjectiveDoc>("objectives")
      .findOne({ _id: new ObjectId(objectiveId), organizationId: req.principal!.organizationId });
    if (!obj) {
      throw new NotFoundError("Objective not found");
    }
    assertProjectAccess(req.principal!, obj.projectId);
    assertObjectiveTransition(obj.status, "CANCELLED");

    const updated = await db.collection<ObjectiveDoc>("objectives").findOneAndUpdate(
      { _id: obj._id, organizationId: req.principal!.organizationId, version: obj.version },
      { $set: { status: "CANCELLED", updatedAt: new Date() }, $inc: { version: 1 } },
      { returnDocument: "after" },
    );

    await recordAuditEvent({
      organizationId: req.principal!.organizationId,
      actorType: "USER",
      actorId: req.principal!.userId.toHexString(),
      action: "OBJECTIVE_CANCELLED",
      resourceType: "OBJECTIVE",
      resourceId: objectiveId,
      projectId: obj.projectId,
      correlationId: req.correlationId,
    });

    res.json(updated);
  },
);
