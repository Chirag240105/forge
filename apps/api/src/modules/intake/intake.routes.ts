import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { authenticate, requireRoles } from "../../common/middleware/auth.js";
import { validateRequest } from "../../common/middleware/validate.js";
import { getDb } from "../../database/connection.js";
import type { ProcurementPackageDoc, ProjectDoc } from "../../database/models/documents.js";
import { recordAuditEvent } from "../audit/audit.service.js";

const intakeSchema = z.object({
  input: z.string().min(5).max(5000),
  createDraft: z.boolean().default(false),
});

export function extractProcurementIntent(raw: string) {
  const voltageMatch = raw.match(/(\d+(?:\.\d+)?)\s*(kV|V)\b/i);
  const voltage = voltageMatch ? `${voltageMatch[1]}${voltageMatch[2]}` : null;

  let packageType = "OTHER";
  if (/switchgear/i.test(raw)) packageType = "SWITCHGEAR";
  else if (/transformer/i.test(raw)) packageType = "TRANSFORMER";
  else if (/generator/i.test(raw)) packageType = "GENERATOR";
  else if (/ups/i.test(raw)) packageType = "UPS";
  else if (/chiller|hvac|cooling/i.test(raw)) packageType = "COOLING_HVAC";

  const projectMatch = raw.match(/(?:for\s+(?:our\s+|the\s+)?)([A-Za-z0-9\s-]+?)\s+(?:data[- ]?center|project)/i);
  const projectName = projectMatch?.[1]?.trim() ? `${projectMatch[1].trim()} Data Center` : null;

  const packageName = [voltage, packageType === "OTHER" ? "Procurement Package" : `${packageType.charAt(0)}${packageType.slice(1).toLowerCase()} Package`]
    .filter(Boolean)
    .join(" ");

  const missingInformation: string[] = [];
  const clarificationQuestions: string[] = [];
  if (!projectName) {
    missingInformation.push("projectName");
    clarificationQuestions.push("Which project should this procurement package belong to?");
  }
  if (!/required\s+on\s+site|by\s+\d{4}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(raw)) {
    missingInformation.push("requiredOnSiteDate");
    clarificationQuestions.push("What is the required-on-site delivery date?");
  }
  missingInformation.push("vendorNames");
  clarificationQuestions.push("Please upload supplier bids or add vendor names to associate with this package.");

  return {
    projectName,
    packageName,
    packageType,
    voltage,
    objective: raw.trim(),
    missingInformation,
    clarificationQuestions,
  };
}

export const intakeRouter = Router();

intakeRouter.post(
  "/parse",
  authenticate,
  requireRoles("ORG_ADMIN", "PROJECT_MANAGER", "PROCUREMENT_MANAGER"),
  validateRequest({ body: intakeSchema }),
  async (req, res) => {
    const db = getDb();
    const principal = req.principal!;
    const { input, createDraft } = req.body as z.infer<typeof intakeSchema>;
    const extracted = extractProcurementIntent(input);

    // Duplicate detection against existing org projects
    const existingProjects = await db
      .collection<ProjectDoc>("projects")
      .find({ organizationId: principal.organizationId, status: "ACTIVE" })
      .toArray();

    const matchedProject = extracted.projectName
      ? existingProjects.find((p) => p.name.toLowerCase().includes(extracted.projectName!.split(" ")[0]!.toLowerCase()))
      : undefined;

    let draftProjectId: string | null = matchedProject ? matchedProject._id.toHexString() : null;
    let draftPackageId: string | null = null;

    if (createDraft) {
      const now = new Date();
      let projectObjId = matchedProject?._id;
      if (!projectObjId) {
        projectObjId = new ObjectId();
        const name = extracted.projectName ?? "New Procurement Project";
        const code = `${name.replace(/[^A-Za-z0-9]/g, "").slice(0, 6).toUpperCase() || "PRJ"}-${String(now.getTime()).slice(-4)}`;
        await db.collection<ProjectDoc>("projects").insertOne({
          _id: projectObjId,
          organizationId: principal.organizationId,
          name,
          code,
          description: `Drafted from intake: ${extracted.objective.slice(0, 200)}`,
          status: "ACTIVE",
          createdBy: principal.userId,
          createdAt: now,
          updatedAt: now,
        });
        draftProjectId = projectObjId.toHexString();
      }

      const pkgObjId = new ObjectId();
      await db.collection<ProcurementPackageDoc>("procurementPackages").insertOne({
        _id: pkgObjId,
        organizationId: principal.organizationId,
        projectId: projectObjId,
        name: extracted.packageName,
        packageType: extracted.packageType,
        scope: extracted.objective,
        currency: "USD",
        requiredOnSiteDate: null,
        evaluationCriteria: [
          { key: "technical_compliance", weight: 0.45 },
          { key: "evaluated_price", weight: 0.35 },
          { key: "delivery_risk", weight: 0.2 },
        ],
        status: "DRAFT",
        createdBy: principal.userId,
        createdAt: now,
        updatedAt: now,
      });
      draftPackageId = pkgObjId.toHexString();

      await recordAuditEvent({
        organizationId: principal.organizationId,
        actorType: "USER",
        actorId: principal.userId.toHexString(),
        action: "INTAKE_DRAFT_CREATED",
        resourceType: "PROCUREMENT_PACKAGE",
        resourceId: draftPackageId,
        projectId: projectObjId,
        correlationId: req.correlationId,
        metadata: { packageType: extracted.packageType },
      });
    }

    res.status(createDraft ? 201 : 200).json({
      extracted,
      duplicateProjectDetected: Boolean(matchedProject),
      draftProjectId,
      draftPackageId,
    });
  },
);
