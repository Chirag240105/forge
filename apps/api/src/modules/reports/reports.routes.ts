import { Router } from "express";
import { ObjectId } from "mongodb";
import { assertProjectAccess, authenticate, requireRoles } from "../../common/middleware/auth.js";
import { BadRequestError, NotFoundError } from "../../common/errors/app-error.js";
import { getDb } from "../../database/connection.js";
import type { ObjectiveDoc, ReportDoc } from "../../database/models/documents.js";
import { getStorageProvider } from "../../integrations/storage/storage-provider.js";
import { generateObjectiveReport } from "./reports.service.js";

export const reportsRouter = Router();

reportsRouter.post(
  "/objectives/:objectiveId/reports",
  authenticate,
  requireRoles("ORG_ADMIN", "PROJECT_MANAGER", "PROCUREMENT_MANAGER", "APPROVER"),
  async (req, res) => {
    const report = await generateObjectiveReport(
      req.principal!,
      req.params.objectiveId as string,
      req.correlationId,
    );
    res.status(201).json(report);
  },
);

reportsRouter.get("/objectives/:objectiveId/reports", authenticate, async (req, res) => {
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
    .collection<ReportDoc>("reports")
    .find({ organizationId: req.principal!.organizationId, objectiveId: obj._id })
    .sort({ version: -1 })
    .toArray();
  res.json({ items });
});

reportsRouter.get("/reports/:reportId/download-url", authenticate, async (req, res) => {
  const reportId = req.params.reportId as string;
  if (!ObjectId.isValid(reportId)) {
    throw new BadRequestError("Invalid reportId");
  }
  const report = await getDb()
    .collection<ReportDoc>("reports")
    .findOne({ _id: new ObjectId(reportId), organizationId: req.principal!.organizationId });
  if (!report) {
    throw new NotFoundError("Report not found");
  }
  assertProjectAccess(req.principal!, report.projectId);

  const downloadSlot = await getStorageProvider().createPresignedDownloadUrl({
    key: report.s3Key,
    expiresInSeconds: 120,
  });
  res.json(downloadSlot);
});

reportsRouter.get("/reports/:reportId/pdf", authenticate, async (req, res) => {
  const reportId = req.params.reportId as string;
  if (!ObjectId.isValid(reportId)) {
    throw new BadRequestError("Invalid reportId");
  }
  const report = await getDb()
    .collection<ReportDoc>("reports")
    .findOne({ _id: new ObjectId(reportId), organizationId: req.principal!.organizationId });
  if (!report) {
    throw new NotFoundError("Report not found");
  }
  assertProjectAccess(req.principal!, report.projectId);

  const buffer = await getStorageProvider().getObjectBuffer(report.s3Key);
  res.setHeader("content-type", "application/pdf");
  res.setHeader("content-disposition", `attachment; filename="forge-report-v${report.version}.pdf"`);
  res.send(buffer);
});
