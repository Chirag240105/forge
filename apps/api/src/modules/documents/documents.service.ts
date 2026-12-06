import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { fileTypeFromBuffer } from "file-type";
import { ObjectId } from "mongodb";
import { getEnv } from "../../config/env.js";
import { getDb } from "../../database/connection.js";
import type {
  DocumentDoc,
  DocumentVersionDoc,
  ExtractedArtifactDoc,
  ProjectDoc,
} from "../../database/models/documents.js";
import { BadRequestError, NotFoundError } from "../../common/errors/app-error.js";
import { assertProjectAccess } from "../../common/middleware/auth.js";
import type { AuthenticatedPrincipal, DocumentType } from "../../common/types/domain.js";
import { getAiServiceClient } from "../../integrations/ai-service/ai-client.js";
import { getStorageProvider } from "../../integrations/storage/storage-provider.js";
import { recordAuditEvent } from "../audit/audit.service.js";

const ALLOWED_EXTENSIONS = new Set([".pdf", ".docx", ".xlsx", ".csv", ".txt"]);
const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "text/plain",
]);

/**
 * Strips directory traversal segments and enforces the allowed procurement file extension list.
 */
export function sanitizeFileName(rawName: string): string {
  const base = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, "_");
  if (!base || base.startsWith(".")) {
    throw new BadRequestError("Invalid file name");
  }
  const ext = path.extname(base).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new BadRequestError(
      `Unsupported file extension "${ext}". Allowed: ${Array.from(ALLOWED_EXTENSIONS).join(", ")}`,
    );
  }
  return base;
}

/**
 * Validates actual file bytes against declared extension/MIME type so a
 * renamed executable or HTML payload cannot masquerade as a PDF/DOCX/XLSX.
 */
export async function validateFileSignature(buffer: Buffer, fileName: string, declaredMime: string): Promise<void> {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".csv" || ext === ".txt") {
    // Reject null bytes / binary control sequences in text-based formats
    if (buffer.includes(0x00)) {
      throw new BadRequestError("File contains binary null bytes and is not valid CSV/TXT");
    }
    return;
  }

  const detected = await fileTypeFromBuffer(buffer);
  if (!detected) {
    throw new BadRequestError("Could not verify binary file signature");
  }

  if (ext === ".pdf" && detected.mime !== "application/pdf") {
    throw new BadRequestError(`File signature mismatch: expected PDF, got ${detected.mime}`);
  }
  if (ext === ".docx" && detected.mime !== "application/vnd.openxmlformats-officedocument.wordprocessingml.document" && detected.mime !== "application/zip") {
    throw new BadRequestError(`File signature mismatch: expected DOCX, got ${detected.mime}`);
  }
  if (ext === ".xlsx" && detected.mime !== "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" && detected.mime !== "application/zip") {
    throw new BadRequestError(`File signature mismatch: expected XLSX, got ${detected.mime}`);
  }
  if (!ALLOWED_MIME_TYPES.has(declaredMime)) {
    throw new BadRequestError(`Unsupported MIME type: ${declaredMime}`);
  }
}

export async function requestDocumentUpload(
  principal: AuthenticatedPrincipal,
  params: {
    projectId: string;
    packageId?: string;
    vendorId?: string;
    documentId?: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    documentType: DocumentType;
    correlationId: string;
  },
) {
  if (!ObjectId.isValid(params.projectId)) {
    throw new BadRequestError("Invalid projectId");
  }
  const projectId = new ObjectId(params.projectId);
  assertProjectAccess(principal, projectId);

  const env = getEnv();
  if (params.sizeBytes <= 0 || params.sizeBytes > env.MAX_UPLOAD_SIZE_BYTES) {
    throw new BadRequestError(
      `File size must be between 1 and ${env.MAX_UPLOAD_SIZE_BYTES} bytes`,
    );
  }
  if (!ALLOWED_MIME_TYPES.has(params.mimeType)) {
    throw new BadRequestError(`Unsupported MIME type: ${params.mimeType}`);
  }

  const safeName = sanitizeFileName(params.fileName);
  const db = getDb();

  const project = await db
    .collection<ProjectDoc>("projects")
    .findOne({ _id: projectId, organizationId: principal.organizationId });
  if (!project) {
    throw new NotFoundError("Project not found");
  }

  const now = new Date();
  let documentId: ObjectId;
  let nextVersion = 1;

  if (params.documentId) {
    if (!ObjectId.isValid(params.documentId)) {
      throw new BadRequestError("Invalid documentId");
    }
    documentId = new ObjectId(params.documentId);
    const existingDoc = await db
      .collection<DocumentDoc>("documents")
      .findOne({ _id: documentId, organizationId: principal.organizationId, projectId });
    if (!existingDoc) {
      throw new NotFoundError("Document not found");
    }
    const latestVer = await db
      .collection<DocumentVersionDoc>("documentVersions")
      .find({ documentId })
      .sort({ version: -1 })
      .limit(1)
      .next();
    nextVersion = (latestVer?.version ?? 0) + 1;
  } else {
    documentId = new ObjectId();
    const docRecord: DocumentDoc = {
      _id: documentId,
      organizationId: principal.organizationId,
      projectId,
      packageId: params.packageId && ObjectId.isValid(params.packageId) ? new ObjectId(params.packageId) : null,
      vendorId: params.vendorId && ObjectId.isValid(params.vendorId) ? new ObjectId(params.vendorId) : null,
      name: safeName,
      documentType: params.documentType,
      currentVersionId: null,
      createdBy: principal.userId,
      createdAt: now,
      updatedAt: now,
    };
    await db.collection<DocumentDoc>("documents").insertOne(docRecord);
  }

  const versionId = new ObjectId();
  const s3Key = `${principal.organizationId.toHexString()}/${projectId.toHexString()}/${documentId.toHexString()}/v${nextVersion}/${randomUUID()}`;
  const storage = getStorageProvider();
  const uploadSlot = await storage.createPresignedUploadUrl({
    key: s3Key,
    contentType: params.mimeType,
    expiresInSeconds: env.AWS_S3_UPLOAD_URL_EXPIRY_SECONDS,
  });

  const versionRecord: DocumentVersionDoc = {
    _id: versionId,
    organizationId: principal.organizationId,
    projectId,
    documentId,
    version: nextVersion,
    s3: {
      bucket: uploadSlot.bucket,
      key: uploadSlot.key,
    },
    mimeType: params.mimeType,
    sizeBytes: params.sizeBytes,
    sha256: "",
    processingStatus: "PENDING_UPLOAD",
    extractionVersion: "extractor-v1",
    uploadedBy: principal.userId,
    uploadedAt: now,
    processedAt: null,
  };

  await db.collection<DocumentVersionDoc>("documentVersions").insertOne(versionRecord);

  await recordAuditEvent({
    organizationId: principal.organizationId,
    actorType: "USER",
    actorId: principal.userId.toHexString(),
    action: "DOCUMENT_UPLOAD_REQUESTED",
    resourceType: "DOCUMENT_VERSION",
    resourceId: versionId.toHexString(),
    projectId,
    correlationId: params.correlationId,
    metadata: { documentId: documentId.toHexString(), version: nextVersion, fileName: safeName },
  });

  return {
    documentId: documentId.toHexString(),
    documentVersionId: versionId.toHexString(),
    version: nextVersion,
    uploadUrl: uploadSlot.url,
    bucket: uploadSlot.bucket,
    key: uploadSlot.key,
    expiresInSeconds: uploadSlot.expiresInSeconds,
  };
}

export async function completeDocumentUpload(
  principal: AuthenticatedPrincipal,
  params: {
    documentId: string;
    documentVersionId: string;
    correlationId: string;
  },
) {
  if (!ObjectId.isValid(params.documentId) || !ObjectId.isValid(params.documentVersionId)) {
    throw new BadRequestError("Invalid documentId or documentVersionId");
  }

  const db = getDb();
  const docId = new ObjectId(params.documentId);
  const verId = new ObjectId(params.documentVersionId);

  const doc = await db
    .collection<DocumentDoc>("documents")
    .findOne({ _id: docId, organizationId: principal.organizationId });
  if (!doc) {
    throw new NotFoundError("Document not found");
  }
  assertProjectAccess(principal, doc.projectId);

  const version = await db.collection<DocumentVersionDoc>("documentVersions").findOne({
    _id: verId,
    documentId: docId,
    organizationId: principal.organizationId,
  });
  if (!version) {
    throw new NotFoundError("Document version not found");
  }

  const storage = getStorageProvider();
  const head = await storage.headObject(version.s3.key);
  if (!head) {
    throw new BadRequestError("Uploaded object not found in storage");
  }

  const env = getEnv();
  if (head.contentLength !== version.sizeBytes || head.contentLength > env.MAX_UPLOAD_SIZE_BYTES) {
    throw new BadRequestError("Uploaded object size does not match the requested upload");
  }
  if (head.contentType !== version.mimeType) {
    throw new BadRequestError("Uploaded object content type does not match the requested upload");
  }

  const fileBytes = await storage.getObjectBuffer(version.s3.key);
  await validateFileSignature(fileBytes, doc.name, version.mimeType);

  const sha256 = createHash("sha256").update(fileBytes).digest("hex");

  await db.collection<DocumentVersionDoc>("documentVersions").updateOne(
    { _id: verId, organizationId: principal.organizationId },
    {
      $set: {
        sha256,
        sizeBytes: fileBytes.length,
        processingStatus: "PROCESSING",
      },
    },
  );

  await db.collection<DocumentDoc>("documents").updateOne(
    { _id: docId, organizationId: principal.organizationId },
    { $set: { currentVersionId: verId, updatedAt: new Date() } },
  );

  // Trigger AI document extraction
  try {
    const aiResult = await getAiServiceClient().processDocument({
      correlationId: params.correlationId,
      organizationId: principal.organizationId.toHexString(),
      projectId: doc.projectId.toHexString(),
      documentId: docId.toHexString(),
      documentVersionId: verId.toHexString(),
      fileName: doc.name,
      mimeType: version.mimeType,
      contentBase64: fileBytes.toString("base64"),
      s3Bucket: version.s3.bucket,
      s3Key: version.s3.key,
    });

    const artifact: ExtractedArtifactDoc = {
      _id: new ObjectId(),
      organizationId: principal.organizationId,
      projectId: doc.projectId,
      documentId: docId,
      documentVersionId: verId,
      artifactType: "LAYOUT_EXTRACTION",
      extractedText: aiResult.extractedText,
      pages: aiResult.pages,
      status: aiResult.status,
      pageCount: aiResult.pageCount,
      createdAt: new Date(),
    };
    await db.collection<ExtractedArtifactDoc>("extractedArtifacts").insertOne(artifact);

    const finalStatus = aiResult.status === "READY" ? "READY" : "FAILED";
    await db.collection<DocumentVersionDoc>("documentVersions").updateOne(
      { _id: verId },
      { $set: { processingStatus: finalStatus, processedAt: new Date() } },
    );

    return {
      documentId: docId.toHexString(),
      documentVersionId: verId.toHexString(),
      sha256,
      processingStatus: finalStatus,
      pageCount: aiResult.pageCount,
      warnings: aiResult.warnings,
    };
  } catch (err) {
    await db.collection<DocumentVersionDoc>("documentVersions").updateOne(
      { _id: verId },
      {
        $set: {
          processingStatus: "FAILED",
          errorMessage: (err as Error).message,
        },
      },
    );
    return {
      documentId: docId.toHexString(),
      documentVersionId: verId.toHexString(),
      sha256,
      processingStatus: "FAILED",
      error: (err as Error).message,
    };
  }
}

/** Remove S3 objects before deleting their MongoDB references so failures remain retryable. */
export async function deleteDocument(principal: AuthenticatedPrincipal, documentId: string) {
  if (!ObjectId.isValid(documentId)) throw new BadRequestError("Invalid documentId");
  const db = getDb();
  const docId = new ObjectId(documentId);
  const doc = await db.collection<DocumentDoc>("documents").findOne({
    _id: docId,
    organizationId: principal.organizationId,
  });
  if (!doc) throw new NotFoundError("Document not found");
  assertProjectAccess(principal, doc.projectId);

  const versions = await db.collection<DocumentVersionDoc>("documentVersions")
    .find({ documentId: docId, organizationId: principal.organizationId }).toArray();
  const storage = getStorageProvider();
  for (const version of versions) {
    // Skip S3 deletion if the upload never completed; ignore NoSuchKey if already absent.
    if (version.processingStatus === "PENDING_UPLOAD") continue;
    try {
      await storage.deleteObject(version.s3.key);
    } catch (err: unknown) {
      const code = (err as { name?: string })?.name;
      if (code !== "NoSuchKey") throw err;
    }
  }

  await db.collection("extractedArtifacts").deleteMany({ documentId: docId, organizationId: principal.organizationId });
  await db.collection("documentVersions").deleteMany({ documentId: docId, organizationId: principal.organizationId });
  await db.collection<DocumentDoc>("documents").deleteOne({ _id: docId, organizationId: principal.organizationId });
  return { documentId: docId.toHexString(), deleted: true };
}
