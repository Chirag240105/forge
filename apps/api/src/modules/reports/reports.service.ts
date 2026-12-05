import { createHash } from "node:crypto";
import { ObjectId } from "mongodb";
import PDFDocument from "pdfkit";
import { getDb } from "../../database/connection.js";
import type {
  ApprovalDoc,
  BidDoc,
  DocumentDoc,
  FindingDoc,
  ObjectiveDoc,
  ProcurementPackageDoc,
  ProjectDoc,
  ReportDoc,
  VendorDoc,
} from "../../database/models/documents.js";
import { BadRequestError, NotFoundError } from "../../common/errors/app-error.js";
import { assertProjectAccess } from "../../common/middleware/auth.js";
import type { AuthenticatedPrincipal } from "../../common/types/domain.js";
import { getStorageProvider } from "../../integrations/storage/storage-provider.js";
import { recordAuditEvent } from "../audit/audit.service.js";

function renderPdfBuffer(payload: {
  reportTitle: string;
  projectName: string;
  packageName: string;
  objectiveRequest: string;
  objectiveStatus: string;
  approvalStatus: string;
  bids: BidDoc[];
  findings: FindingDoc[];
  names: Map<string, string>;
}): Promise<Buffer> {
  // Agents write database ids into their text. A reader needs the vendor or file name.
  // A bid id has no name of its own; the vendor is already on the same line.
  const named = (text: string) =>
    text.replace(/Bid [0-9a-f]{24}/g, "Bid").replace(/\b[0-9a-f]{24}\b/g, (id) => payload.names.get(id) ?? id);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.fontSize(20).text("FORGE PROCUREMENT INTELLIGENCE REPORT");
    doc.moveDown(0.5);
    doc.fontSize(12).text(`Title: ${payload.reportTitle}`);
    doc.text(`Project: ${payload.projectName}`);
    doc.text(`Package: ${payload.packageName}`);
    doc.text(`Objective Status: ${payload.objectiveStatus}`);
    doc.text(`Approval Status: ${payload.approvalStatus}`);
    doc.moveDown();

    doc.fontSize(14).text("1. Objective & Scope");
    doc.fontSize(10).text(payload.objectiveRequest);
    doc.moveDown();

    doc.fontSize(14).text("2. Bid Summary");
    if (payload.bids.length === 0) {
      doc.fontSize(10).text("No structured bids recorded.");
    } else {
      for (const bid of payload.bids) {
        doc
          .fontSize(10)
          .text(
            `- ${payload.names.get(bid.vendorId.toHexString()) ?? `Vendor ${bid.vendorId.toHexString()}`}: ${bid.currency} ${bid.quotedTotal} | Lead Time: ${bid.leadTimeWeeks ?? "Not stated"} weeks | Exclusions: ${bid.exclusions.join(", ") || "None stated"}`,
          );
      }
    }
    doc.moveDown();

    doc.fontSize(14).text("3. Verified Findings & Evidence");
    for (const f of payload.findings) {
      doc
        .fontSize(10)
        .text(named(`[${f.assessment}] (${f.severity}) ${f.subject}: ${f.claim}`));
      doc
        .fontSize(9)
        .text(
          `   Confidence: ${f.confidence.toFixed(2)} | Verification: ${f.verificationStatus} | Evidence refs: ${f.evidenceRefs.length}`,
        );
      for (const ev of f.evidenceRefs.slice(0, 3)) {
        doc
          .fontSize(8)
          .text(
            `   -> ${named(ev.documentId.toHexString())} (p.${ev.page ?? "?"}, ${ev.section ?? "N/A"}): "${named(ev.excerpt).slice(0, 140)}"`,
          );
      }
      doc.moveDown(0.3);
    }

    doc.moveDown();
    doc
      .fontSize(9)
      .text(
        "Governance Notice: Forge is recommendation-first. Consequential procurement awards and purchase orders require explicit human approval.",
      );

    doc.end();
  });
}

/**
 * Generates an immutable, versioned PDF procurement report from verified findings,
 * bid comparisons, and approval status, and stores it in private object storage.
 */
export async function generateObjectiveReport(
  principal: AuthenticatedPrincipal,
  objectiveIdStr: string,
  correlationId: string,
) {
  if (!ObjectId.isValid(objectiveIdStr)) {
    throw new BadRequestError("Invalid objectiveId");
  }
  const db = getDb();
  const objectiveId = new ObjectId(objectiveIdStr);

  const objective = await db
    .collection<ObjectiveDoc>("objectives")
    .findOne({ _id: objectiveId, organizationId: principal.organizationId });
  if (!objective) {
    throw new NotFoundError("Objective not found");
  }
  assertProjectAccess(principal, objective.projectId);

  const [project, pkg, bids, findings, latestApproval, latestReport, vendors, documents] = await Promise.all([
    db.collection<ProjectDoc>("projects").findOne({ _id: objective.projectId }),
    db.collection<ProcurementPackageDoc>("procurementPackages").findOne({ _id: objective.packageId }),
    db
      .collection<BidDoc>("bids")
      .find({ organizationId: principal.organizationId, packageId: objective.packageId })
      .toArray(),
    db
      .collection<FindingDoc>("findings")
      .find({ organizationId: principal.organizationId, objectiveId })
      .toArray(),
    db
      .collection<ApprovalDoc>("approvals")
      .find({ organizationId: principal.organizationId, objectiveId })
      .sort({ requestedAt: -1 })
      .limit(1)
      .next(),
    db
      .collection<ReportDoc>("reports")
      .find({ organizationId: principal.organizationId, objectiveId })
      .sort({ version: -1 })
      .limit(1)
      .next(),
    db.collection<VendorDoc>("vendors").find({ organizationId: principal.organizationId }).toArray(),
    db
      .collection<DocumentDoc>("documents")
      .find({ organizationId: principal.organizationId, projectId: objective.projectId })
      .toArray(),
  ]);

  const nextVersion = (latestReport?.version ?? 0) + 1;
  const pdfBuffer = await renderPdfBuffer({
    reportTitle: objective.title,
    projectName: project?.name ?? objective.projectId.toHexString(),
    packageName: pkg?.name ?? objective.packageId.toHexString(),
    objectiveRequest: objective.rawRequest,
    objectiveStatus: objective.status,
    approvalStatus: latestApproval?.status ?? "NOT_REQUESTED",
    bids,
    findings,
    names: new Map([...vendors, ...documents].map((x) => [x._id.toHexString(), x.name])),
  });

  const contentHash = createHash("sha256").update(pdfBuffer).digest("hex");
  const s3Key = `${principal.organizationId.toHexString()}/${objective.projectId.toHexString()}/reports/${objectiveId.toHexString()}/report-v${nextVersion}.pdf`;

  const storage = getStorageProvider();
  await storage.putObject({
    key: s3Key,
    body: pdfBuffer,
    contentType: "application/pdf",
  });

  const reportDoc: ReportDoc = {
    _id: new ObjectId(),
    organizationId: principal.organizationId,
    projectId: objective.projectId,
    objectiveId,
    version: nextVersion,
    status: "READY",
    s3Key,
    contentHash,
    summaryPayload: {
      bidCount: bids.length,
      findingCount: findings.length,
      approvalStatus: latestApproval?.status ?? "NOT_REQUESTED",
    },
    generatedAt: new Date(),
    generatedBy: principal.userId,
  };

  await db.collection<ReportDoc>("reports").insertOne(reportDoc);

  await recordAuditEvent({
    organizationId: principal.organizationId,
    actorType: "USER",
    actorId: principal.userId.toHexString(),
    action: "REPORT_GENERATED",
    resourceType: "REPORT",
    resourceId: reportDoc._id.toHexString(),
    projectId: objective.projectId,
    correlationId,
    metadata: { version: nextVersion, contentHash },
  });

  return reportDoc;
}
