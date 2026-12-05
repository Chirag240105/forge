import { Router } from "express";
import { ObjectId } from "mongodb";
import { assertProjectAccess, authenticate } from "../../common/middleware/auth.js";
import { BadRequestError, NotFoundError } from "../../common/errors/app-error.js";
import { getDb } from "../../database/connection.js";
import type {
  EvidenceReferenceDoc,
  FindingDoc,
  ObjectiveDoc,
} from "../../database/models/documents.js";

export const findingsRouter = Router();

findingsRouter.get("/objectives/:objectiveId/findings", authenticate, async (req, res) => {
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

  const items = await db
    .collection<FindingDoc>("findings")
    .find({ organizationId: req.principal!.organizationId, objectiveId: obj._id })
    .sort({ createdAt: 1 })
    .toArray();
  res.json({ items });
});

findingsRouter.get("/objectives/:objectiveId/evidence", authenticate, async (req, res) => {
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

  const items = await db
    .collection<EvidenceReferenceDoc>("evidenceReferences")
    .find({ organizationId: req.principal!.organizationId, objectiveId: obj._id })
    .toArray();
  res.json({ items });
});
