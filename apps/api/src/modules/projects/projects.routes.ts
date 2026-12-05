import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { assertProjectAccess, authenticate, requireRoles } from "../../common/middleware/auth.js";
import { validateRequest } from "../../common/middleware/validate.js";
import { BadRequestError, NotFoundError } from "../../common/errors/app-error.js";
import { getDb } from "../../database/connection.js";
import type { ProjectDoc } from "../../database/models/documents.js";
import { recordAuditEvent } from "../audit/audit.service.js";

const createProjectSchema = z.object({
  name: z.string().min(2).max(150),
  code: z.string().min(2).max(40).regex(/^[A-Za-z0-9_-]+$/),
  description: z.string().max(2000).default(""),
  location: z
    .object({
      country: z.string().optional(),
      region: z.string().optional(),
    })
    .optional(),
});

const updateProjectSchema = z.object({
  name: z.string().min(2).max(150).optional(),
  description: z.string().max(2000).optional(),
  location: z
    .object({
      country: z.string().optional(),
      region: z.string().optional(),
    })
    .optional(),
});

const listQuerySchema = z.object({
  status: z.enum(["ACTIVE", "ARCHIVED"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const projectsRouter = Router();

projectsRouter.post(
  "/",
  authenticate,
  requireRoles("ORG_ADMIN", "PROJECT_MANAGER"),
  validateRequest({ body: createProjectSchema }),
  async (req, res) => {
    const db = getDb();
    const principal = req.principal!;
    const now = new Date();

    const project: ProjectDoc = {
      _id: new ObjectId(),
      organizationId: principal.organizationId,
      name: req.body.name.trim(),
      code: req.body.code.trim().toUpperCase(),
      description: req.body.description,
      location: req.body.location,
      status: "ACTIVE",
      createdBy: principal.userId,
      createdAt: now,
      updatedAt: now,
    };

    await db.collection<ProjectDoc>("projects").insertOne(project);

    await recordAuditEvent({
      organizationId: principal.organizationId,
      actorType: "USER",
      actorId: principal.userId.toHexString(),
      action: "PROJECT_CREATED",
      resourceType: "PROJECT",
      resourceId: project._id.toHexString(),
      projectId: project._id,
      correlationId: req.correlationId,
      metadata: { code: project.code },
    });

    res.status(201).json(project);
  },
);

projectsRouter.get(
  "/",
  authenticate,
  validateRequest({ query: listQuerySchema }),
  async (req, res) => {
    const db = getDb();
    const principal = req.principal!;
    const query = req.query as unknown as z.infer<typeof listQuerySchema>;

    const filter: Record<string, unknown> = {
      organizationId: principal.organizationId,
    };
    if (query.status) {
      filter.status = query.status;
    }
    if (principal.role !== "ORG_ADMIN" && principal.projectIds.length > 0) {
      filter._id = { $in: principal.projectIds };
    }

    const col = db.collection<ProjectDoc>("projects");
    const skip = (query.page - 1) * query.limit;
    const [items, total] = await Promise.all([
      col.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(query.limit).toArray(),
      col.countDocuments(filter),
    ]);

    res.json({
      items,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    });
  },
);

projectsRouter.get("/:projectId", authenticate, async (req, res) => {
  const projectId = req.params.projectId as string;
  if (!ObjectId.isValid(projectId)) {
    throw new BadRequestError("Invalid projectId");
  }
  const pid = new ObjectId(projectId);
  assertProjectAccess(req.principal!, pid);

  const project = await getDb()
    .collection<ProjectDoc>("projects")
    .findOne({ _id: pid, organizationId: req.principal!.organizationId });
  if (!project) {
    throw new NotFoundError("Project not found");
  }
  res.json(project);
});

projectsRouter.patch(
  "/:projectId",
  authenticate,
  requireRoles("ORG_ADMIN", "PROJECT_MANAGER"),
  validateRequest({ body: updateProjectSchema }),
  async (req, res) => {
    const projectId = req.params.projectId as string;
    if (!ObjectId.isValid(projectId)) {
      throw new BadRequestError("Invalid projectId");
    }
    const pid = new ObjectId(projectId);
    assertProjectAccess(req.principal!, pid);

    const updated = await getDb()
      .collection<ProjectDoc>("projects")
      .findOneAndUpdate(
        { _id: pid, organizationId: req.principal!.organizationId },
        { $set: { ...req.body, updatedAt: new Date() } },
        { returnDocument: "after" },
      );
    if (!updated) {
      throw new NotFoundError("Project not found");
    }
    res.json(updated);
  },
);

projectsRouter.post(
  "/:projectId/archive",
  authenticate,
  requireRoles("ORG_ADMIN", "PROJECT_MANAGER"),
  async (req, res) => {
    const projectId = req.params.projectId as string;
    if (!ObjectId.isValid(projectId)) {
      throw new BadRequestError("Invalid projectId");
    }
    const pid = new ObjectId(projectId);
    assertProjectAccess(req.principal!, pid);

    const updated = await getDb()
      .collection<ProjectDoc>("projects")
      .findOneAndUpdate(
        { _id: pid, organizationId: req.principal!.organizationId },
        { $set: { status: "ARCHIVED", updatedAt: new Date() } },
        { returnDocument: "after" },
      );
    if (!updated) {
      throw new NotFoundError("Project not found");
    }

    await recordAuditEvent({
      organizationId: req.principal!.organizationId,
      actorType: "USER",
      actorId: req.principal!.userId.toHexString(),
      action: "PROJECT_ARCHIVED",
      resourceType: "PROJECT",
      resourceId: projectId,
      projectId: pid,
      correlationId: req.correlationId,
    });

    res.json(updated);
  },
);
