import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { assertProjectAccess, authenticate, requireRoles } from "../../common/middleware/auth.js";
import { validateRequest } from "../../common/middleware/validate.js";
import { BadRequestError, NotFoundError } from "../../common/errors/app-error.js";
import { getDb } from "../../database/connection.js";
import type { DocumentDoc, DocumentVersionDoc } from "../../database/models/documents.js";
import { getStorageProvider } from "../../integrations/storage/storage-provider.js";
import { completeDocumentUpload, deleteDocument, requestDocumentUpload } from "./documents.service.js";

const uploadUrlSchema = z.object({
  packageId: z.string().optional(),
  vendorId: z.string().optional(),
  documentId: z.string().optional(),
  fileName: z.string().min(1).max(255),
  mimeType: z.string().min(3),
  sizeBytes: z.number().int().positive(),
  documentType: z.enum([
    "TECHNICAL_SPECIFICATION",
    "BID_SUBMISSION",
    "DATASHEET",
    "SCHEDULE",
    "CLARIFICATION",
    "CERTIFICATE",
    "OTHER",
  ]),
});

const completeUploadSchema = z.object({
  documentVersionId: z.string().min(1),
});

export const documentsRouter = Router();

documentsRouter.post(
  "/projects/:projectId/documents/upload-url",
  authenticate,
  requireRoles("ORG_ADMIN", "PROJECT_MANAGER", "PROCUREMENT_MANAGER", "ENGINEER"),
  validateRequest({ body: uploadUrlSchema }),
  async (req, res) => {
    const result = await requestDocumentUpload(req.principal!, {
      projectId: req.params.projectId as string,
      ...req.body,
      correlationId: req.correlationId,
    });
    res.status(201).json(result);
  },
);

documentsRouter.delete("/documents/:documentId", authenticate, requireRoles("ORG_ADMIN", "PROJECT_MANAGER", "PROCUREMENT_MANAGER"), async (req, res) => {
  res.json(await deleteDocument(req.principal!, req.params.documentId as string));
});

documentsRouter.post(
  "/documents/:documentId/complete-upload",
  authenticate,
  requireRoles("ORG_ADMIN", "PROJECT_MANAGER", "PROCUREMENT_MANAGER", "ENGINEER"),
  validateRequest({ body: completeUploadSchema }),
  async (req, res) => {
    const result = await completeDocumentUpload(req.principal!, {
      documentId: req.params.documentId as string,
      documentVersionId: req.body.documentVersionId,
      correlationId: req.correlationId,
    });
    res.json(result);
  },
);

documentsRouter.get("/projects/:projectId/documents", authenticate, async (req, res) => {
  const projectId = req.params.projectId as string;
  if (!ObjectId.isValid(projectId)) {
    throw new BadRequestError("Invalid projectId");
  }
  const pid = new ObjectId(projectId);
  assertProjectAccess(req.principal!, pid);

  const items = await getDb()
    .collection<DocumentDoc>("documents")
    .find({ organizationId: req.principal!.organizationId, projectId: pid })
    .sort({ createdAt: -1 })
    .toArray();
  res.json({ items });
});

documentsRouter.get("/documents/:documentId", authenticate, async (req, res) => {
  const documentId = req.params.documentId as string;
  if (!ObjectId.isValid(documentId)) {
    throw new BadRequestError("Invalid documentId");
  }
  const doc = await getDb()
    .collection<DocumentDoc>("documents")
    .findOne({ _id: new ObjectId(documentId), organizationId: req.principal!.organizationId });
  if (!doc) {
    throw new NotFoundError("Document not found");
  }
  assertProjectAccess(req.principal!, doc.projectId);
  res.json(doc);
});

documentsRouter.get("/documents/:documentId/versions", authenticate, async (req, res) => {
  const documentId = req.params.documentId as string;
  if (!ObjectId.isValid(documentId)) {
    throw new BadRequestError("Invalid documentId");
  }
  const db = getDb();
  const doc = await db
    .collection<DocumentDoc>("documents")
    .findOne({ _id: new ObjectId(documentId), organizationId: req.principal!.organizationId });
  if (!doc) {
    throw new NotFoundError("Document not found");
  }
  assertProjectAccess(req.principal!, doc.projectId);

  const versions = await db
    .collection<DocumentVersionDoc>("documentVersions")
    .find({ documentId: doc._id, organizationId: req.principal!.organizationId })
    .sort({ version: -1 })
    .toArray();
  res.json({ items: versions });
});

documentsRouter.get("/documents/:documentId/download-url", authenticate, async (req, res) => {
  const documentId = req.params.documentId as string;
  if (!ObjectId.isValid(documentId)) {
    throw new BadRequestError("Invalid documentId");
  }
  const db = getDb();
  const doc = await db
    .collection<DocumentDoc>("documents")
    .findOne({ _id: new ObjectId(documentId), organizationId: req.principal!.organizationId });
  if (!doc || !doc.currentVersionId) {
    throw new NotFoundError("Document or uploaded version not found");
  }
  assertProjectAccess(req.principal!, doc.projectId);

  const version = await db
    .collection<DocumentVersionDoc>("documentVersions")
    .findOne({ _id: doc.currentVersionId, organizationId: req.principal!.organizationId });
  if (!version) {
    throw new NotFoundError("Document version not found");
  }

  const downloadSlot = await getStorageProvider().createPresignedDownloadUrl({
    key: version.s3.key,
    expiresInSeconds: 120,
  });
  res.json(downloadSlot);
});
