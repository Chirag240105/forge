import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { getDb } from "../../database/connection.js";
import type {
  AgentRunDoc,
  ApprovalDoc,
  BidDoc,
  BidLineItemDoc,
  DocumentDoc,
  ExtractedArtifactDoc,
  EvidenceReferenceDoc,
  FindingDoc,
  JobQueueDoc,
  ObjectiveDoc,
  ProcurementPackageDoc,
  TaskDoc,
} from "../../database/models/documents.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../common/errors/app-error.js";
import { assertProjectAccess } from "../../common/middleware/auth.js";
import type {
  AgentType,
  AssessmentType,
  AuthenticatedPrincipal,
  EvidenceSourceType,
  ObjectiveStatus,
  SeverityType,
} from "../../common/types/domain.js";
import { validateAgentResultContract } from "../../common/utils/contracts.js";
import { getAiServiceClient } from "../../integrations/ai-service/ai-client.js";
import { recordAuditEvent } from "../audit/audit.service.js";

const VALID_OBJECTIVE_TRANSITIONS: Record<ObjectiveStatus, ObjectiveStatus[]> = {
  DRAFT: ["SUBMITTED", "CANCELLED"],
  SUBMITTED: ["INTERPRETING", "PLANNING", "EXECUTING", "FAILED", "CANCELLED"],
  INTERPRETING: ["AWAITING_CLARIFICATION", "PLANNING", "FAILED", "CANCELLED"],
  AWAITING_CLARIFICATION: ["PLANNING", "CANCELLED"],
  PLANNING: ["EXECUTING", "FAILED", "CANCELLED"],
  EXECUTING: ["VERIFYING", "PAUSED", "NEEDS_ATTENTION", "FAILED", "CANCELLED"],
  VERIFYING: ["AWAITING_HUMAN_REVIEW", "NEEDS_ATTENTION", "FAILED", "CANCELLED"],
  AWAITING_HUMAN_REVIEW: ["COMPLETED", "NEEDS_ATTENTION", "CANCELLED"],
  COMPLETED: [],
  PAUSED: ["EXECUTING", "CANCELLED"],
  NEEDS_ATTENTION: ["EXECUTING", "AWAITING_HUMAN_REVIEW", "CANCELLED"],
  FAILED: ["SUBMITTED", "EXECUTING", "CANCELLED"],
  CANCELLED: [],
};

export function assertObjectiveTransition(from: ObjectiveStatus, to: ObjectiveStatus): void {
  const allowed = VALID_OBJECTIVE_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    throw new ConflictError(`Invalid objective state transition from ${from} to ${to}`);
  }
}

/**
 * Creates a durable procurement objective (with idempotencyKey deduplication) and
 * enqueues a corresponding EXECUTE_OBJECTIVE record in jobQueue before returning.
 */
export async function createObjective(
  principal: AuthenticatedPrincipal,
  params: {
    projectId: string;
    packageId: string;
    title: string;
    rawRequest: string;
    constraints?: Record<string, unknown>;
    idempotencyKey?: string;
    correlationId: string;
  },
) {
  if (!ObjectId.isValid(params.projectId) || !ObjectId.isValid(params.packageId)) {
    throw new BadRequestError("Invalid projectId or packageId");
  }
  const projectId = new ObjectId(params.projectId);
  const packageId = new ObjectId(params.packageId);
  assertProjectAccess(principal, projectId);

  const db = getDb();

  if (params.idempotencyKey) {
    const existing = await db.collection<ObjectiveDoc>("objectives").findOne({
      organizationId: principal.organizationId,
      idempotencyKey: params.idempotencyKey,
    });
    if (existing) {
      return existing;
    }
  }

  const pkg = await db.collection<ProcurementPackageDoc>("procurementPackages").findOne({
    _id: packageId,
    projectId,
    organizationId: principal.organizationId,
  });
  if (!pkg) {
    throw new NotFoundError("Procurement package not found in project");
  }

  const now = new Date();
  const objectiveId = new ObjectId();
  const executionId = `exec-${randomUUID()}`;

  const objective: ObjectiveDoc = {
    _id: objectiveId,
    organizationId: principal.organizationId,
    projectId,
    packageId,
    createdBy: principal.userId,
    title: params.title.trim(),
    rawRequest: params.rawRequest.trim(),
    constraints: params.constraints ?? {},
    normalizedObjective: null,
    status: "SUBMITTED",
    executionId,
    ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}),
    version: 1,
    schemaVersion: 1,
    createdAt: now,
    updatedAt: now,
  };

  await db.collection<ObjectiveDoc>("objectives").insertOne(objective);

  // Persist durable job dispatch record before returning
  const job: JobQueueDoc = {
    _id: new ObjectId(),
    organizationId: principal.organizationId,
    projectId,
    objectiveId,
    jobType: "EXECUTE_OBJECTIVE",
    payload: {
      objectiveId: objectiveId.toHexString(),
      executionId,
      correlationId: params.correlationId,
    },
    status: "QUEUED",
    idempotencyKey: `obj-exec-${objectiveId.toHexString()}-${executionId}`,
    attempt: 0,
    maxAttempts: 3,
    lockedBy: null,
    leaseExpiresAt: null,
    nextRunAt: now,
    lastError: null,
    createdAt: now,
    updatedAt: now,
  };
  await db.collection<JobQueueDoc>("jobQueue").insertOne(job);

  await recordAuditEvent({
    organizationId: principal.organizationId,
    actorType: "USER",
    actorId: principal.userId.toHexString(),
    action: "OBJECTIVE_SUBMITTED",
    resourceType: "OBJECTIVE",
    resourceId: objectiveId.toHexString(),
    projectId,
    correlationId: params.correlationId,
    metadata: { executionId, packageId: packageId.toHexString() },
  });

  return objective;
}

/**
 * Executes an objective through the Python AI service and persists validated
 * tasks, agent runs, findings, evidence references, and approval requests.
 */
export async function executeObjectiveById(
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

  assertObjectiveTransition(objective.status, "EXECUTING");

  // Optimistic concurrency update
  const lockRes = await db.collection<ObjectiveDoc>("objectives").findOneAndUpdate(
    {
      _id: objective._id,
      organizationId: principal.organizationId,
      version: objective.version,
    },
    {
      $set: { status: "EXECUTING", updatedAt: new Date() },
      $inc: { version: 1 },
    },
    { returnDocument: "after" },
  );
  if (!lockRes) {
    throw new ConflictError("Objective was modified concurrently");
  }

  // Gather authorized project/package context strictly scoped by organizationId + projectId
  const [pkg, docs, artifacts, bids] = await Promise.all([
    db.collection<ProcurementPackageDoc>("procurementPackages").findOne({
      _id: objective.packageId,
      organizationId: principal.organizationId,
    }),
    db
      .collection<DocumentDoc>("documents")
      .find({
        organizationId: principal.organizationId,
        projectId: objective.projectId,
        $or: [{ packageId: objective.packageId }, { packageId: null }],
      })
      .toArray(),
    db
      .collection<ExtractedArtifactDoc>("extractedArtifacts")
      .find({
        organizationId: principal.organizationId,
        projectId: objective.projectId,
        status: "READY",
      })
      .toArray(),
    db
      .collection<BidDoc>("bids")
      .find({
        organizationId: principal.organizationId,
        projectId: objective.projectId,
        packageId: objective.packageId,
      })
      .toArray(),
  ]);

  const bidIds = bids.map((b) => b._id);
  const lineItems =
    bidIds.length > 0
      ? await db
          .collection<BidLineItemDoc>("bidLineItems")
          .find({ organizationId: principal.organizationId, bidId: { $in: bidIds } })
          .toArray()
      : [];

  const artifactByVer = new Map<string, ExtractedArtifactDoc>();
  for (const art of artifacts) {
    artifactByVer.set(art.documentVersionId.toHexString(), art);
  }

  const authorizedDocuments = docs
    .filter((d) => d.currentVersionId)
    .map((d) => {
      const verId = d.currentVersionId!.toHexString();
      const art = artifactByVer.get(verId);
      return {
        documentId: d._id.toHexString(),
        documentVersionId: verId,
        name: d.name,
        documentType: d.documentType,
        vendorId: d.vendorId ? d.vendorId.toHexString() : null,
        extractedText: art?.extractedText ?? null,
        pages: art?.pages ?? [],
      };
    });

  const serializedBids = bids.map((b) => ({
    bidId: b._id.toHexString(),
    vendorId: b.vendorId.toHexString(),
    currency: b.currency,
    quotedTotal: b.quotedTotal,
    paymentTerms: b.paymentTerms ?? null,
    validityDays: b.validityDays ?? null,
    leadTimeWeeks: b.leadTimeWeeks ?? null,
    inclusions: b.inclusions,
    exclusions: b.exclusions,
    assumptions: b.assumptions,
    lineItems: lineItems
      .filter((li) => li.bidId.equals(b._id))
      .map((li) => ({
        description: li.description,
        quantity: li.quantity,
        unit: li.unit,
        unitPrice: li.unitPrice,
        totalPrice: li.totalPrice,
        inclusions: li.inclusions,
        exclusions: li.exclusions,
      })),
  }));

  try {
    const aiResponse = await getAiServiceClient().executeObjective({
      schemaVersion: "1.0",
      correlationId,
      organizationId: principal.organizationId.toHexString(),
      projectId: objective.projectId.toHexString(),
      packageId: objective.packageId.toHexString(),
      objectiveId: objective._id.toHexString(),
      executionId: objective.executionId,
      rawRequest: objective.rawRequest,
      constraints: objective.constraints,
      packageContext: {
        name: pkg?.name ?? "",
        packageType: pkg?.packageType ?? "SWITCHGEAR",
        scope: pkg?.scope ?? "",
        currency: pkg?.currency ?? "USD",
        requiredOnSiteDate: pkg?.requiredOnSiteDate?.toISOString() ?? null,
        evaluationCriteria: pkg?.evaluationCriteria ?? [],
      },
      authorizedDocuments,
      bids: serializedBids,
    });

    const now = new Date();

    // Persist planned tasks idempotently
    const taskMap = new Map<string, ObjectId>();
    for (const plannedTask of aiResponse.plan.tasks) {
      const taskId = new ObjectId();
      taskMap.set(plannedTask.taskKey, taskId);
      await db.collection<TaskDoc>("tasks").updateOne(
        { objectiveId: objective._id, taskKey: plannedTask.taskKey },
        {
          $setOnInsert: {
            _id: taskId,
            organizationId: principal.organizationId,
            projectId: objective.projectId,
            objectiveId: objective._id,
            taskKey: plannedTask.taskKey,
            agentType: plannedTask.agentType as AgentType,
            description: plannedTask.description,
            dependsOn: plannedTask.dependsOn,
            acceptanceCriteria: plannedTask.acceptanceCriteria,
            attempt: 1,
            maxAttempts: 2,
            budget: { maxTokens: plannedTask.maxTokens, maxCostUsd: plannedTask.maxCostUsd },
            createdAt: now,
          },
          $set: {
            status: "COMPLETED",
            updatedAt: now,
          },
        },
        { upsert: true },
      );
    }

    // Validate each agent result against the shared JSON Schema contract
    for (const rawResult of aiResponse.agentResults) {
      const valid = validateAgentResultContract(rawResult);
      if (!valid) {
        throw new BadRequestError(
          "AI service returned an agent result that failed JSON Schema contract validation",
          validateAgentResultContract.errors,
        );
      }

      const typed = rawResult as {
        taskId: string;
        agentId: AgentType;
        status: "SUCCEEDED" | "PARTIAL" | "NEEDS_INPUT" | "FAILED";
        findings: Array<{
          category: string;
          subject: string;
          claim: string;
          assessment: AssessmentType;
          severity: SeverityType;
          confidence: number;
          limitations?: string[];
          requiresHumanReview: boolean;
          evidence: Array<{
            documentId: string;
            documentVersionId: string;
            page?: number | null;
            section?: string | null;
            table?: string | null;
            row?: number | null;
            excerpt: string;
            sourceType: EvidenceSourceType;
          }>;
        }>;
        executionMetadata: {
          provider: string;
          model: string;
          promptVersion: string;
          durationMs: number;
          inputTokens: number;
          outputTokens: number;
          estimatedCostUsd: number;
        };
      };

      const taskObjId = taskMap.get(typed.taskId) ?? new ObjectId();
      const runId = new ObjectId();
      const runDoc: AgentRunDoc = {
        _id: runId,
        organizationId: principal.organizationId,
        projectId: objective.projectId,
        objectiveId: objective._id,
        taskId: taskObjId,
        agentId: typed.agentId,
        status: typed.status === "FAILED" ? "FAILED" : typed.status === "PARTIAL" ? "PARTIAL" : "SUCCEEDED",
        attempt: 1,
        modelProvider: typed.executionMetadata.provider,
        modelName: typed.executionMetadata.model,
        promptVersion: typed.executionMetadata.promptVersion,
        inputHash: objective.executionId,
        usage: {
          inputTokens: typed.executionMetadata.inputTokens,
          outputTokens: typed.executionMetadata.outputTokens,
          estimatedCostUsd: typed.executionMetadata.estimatedCostUsd,
        },
        durationMs: typed.executionMetadata.durationMs,
        startedAt: now,
        completedAt: new Date(),
      };
      await db.collection<AgentRunDoc>("agentRuns").insertOne(runDoc);

      for (const f of typed.findings) {
        const findingId = new ObjectId();
        const evidenceRefs = f.evidence
          .filter((e) => ObjectId.isValid(e.documentId) && ObjectId.isValid(e.documentVersionId))
          .map((e) => ({
            documentId: new ObjectId(e.documentId),
            documentVersionId: new ObjectId(e.documentVersionId),
            page: e.page ?? null,
            section: e.section ?? null,
            table: e.table ?? null,
            row: e.row ?? null,
            excerpt: e.excerpt,
            sourceType: e.sourceType,
          }));

        const findingDoc: FindingDoc = {
          _id: findingId,
          organizationId: principal.organizationId,
          projectId: objective.projectId,
          objectiveId: objective._id,
          taskId: taskObjId,
          agentRunId: runId,
          category: f.category,
          subject: f.subject,
          claim: f.claim,
          assessment: f.assessment,
          severity: f.severity,
          confidence: f.confidence,
          limitations: f.limitations ?? [],
          evidenceRefs,
          // Only a quote checked against the document counts as verified.
          verificationStatus: evidenceRefs.some((e) => e.sourceType === "DIRECT") ? "VERIFIED" : "NEEDS_HUMAN_REVIEW",
          requiresHumanReview: f.requiresHumanReview,
          createdAt: now,
        };
        await db.collection<FindingDoc>("findings").insertOne(findingDoc);

        if (evidenceRefs.length > 0) {
          const evDocs: EvidenceReferenceDoc[] = evidenceRefs.map((er) => ({
            _id: new ObjectId(),
            organizationId: principal.organizationId,
            projectId: objective.projectId,
            objectiveId: objective._id,
            findingId,
            documentId: er.documentId,
            documentVersionId: er.documentVersionId,
            page: er.page ?? null,
            section: er.section ?? null,
            excerpt: er.excerpt,
            sourceType: er.sourceType,
            verified: er.sourceType === "DIRECT",
            createdAt: now,
          }));
          await db.collection<EvidenceReferenceDoc>("evidenceReferences").insertMany(evDocs);
        }
      }
    }

    // Transition to AWAITING_HUMAN_REVIEW and create pending approval record
    await db.collection<ObjectiveDoc>("objectives").updateOne(
      { _id: objective._id, organizationId: principal.organizationId },
      {
        $set: {
          status: "AWAITING_HUMAN_REVIEW",
          synthesis: aiResponse.synthesis,
          verificationSummary: aiResponse.verificationSummary,
          totalUsage: aiResponse.totalUsage,
          normalizedObjective: {
            goal: objective.rawRequest,
            constraints: Object.keys(objective.constraints),
            acceptanceCriteria: ["Evidence-backed comparison", "Human approval"],
            missingInformation: [],
          },
          updatedAt: new Date(),
        },
        $inc: { version: 1 },
      },
    );

    const approval: ApprovalDoc = {
      _id: new ObjectId(),
      organizationId: principal.organizationId,
      projectId: objective.projectId,
      objectiveId: objective._id,
      reportId: null,
      approvalType: "RECOMMENDATION_REVIEW",
      status: "PENDING",
      requestedFromRole: "APPROVER",
      decision: null,
      comments: null,
      requestedBy: principal.userId,
      requestedAt: new Date(),
      decidedBy: null,
      decidedAt: null,
      version: 1,
    };
    await db.collection<ApprovalDoc>("approvals").insertOne(approval);

    await db.collection<JobQueueDoc>("jobQueue").updateOne(
      { objectiveId: objective._id, status: { $in: ["QUEUED", "LEASED"] } },
      { $set: { status: "COMPLETED", updatedAt: new Date() } },
    );

    await recordAuditEvent({
      organizationId: principal.organizationId,
      actorType: "SYSTEM",
      actorId: "ai-orchestrator",
      action: "OBJECTIVE_READY_FOR_REVIEW",
      resourceType: "OBJECTIVE",
      resourceId: objective._id.toHexString(),
      projectId: objective.projectId,
      correlationId,
      metadata: {
        approvalId: approval._id.toHexString(),
        verificationSummary: aiResponse.verificationSummary,
      },
    });

    return {
      objectiveId: objective._id.toHexString(),
      executionId: objective.executionId,
      status: "AWAITING_HUMAN_REVIEW",
      approvalId: approval._id.toHexString(),
      synthesis: aiResponse.synthesis,
      verificationSummary: aiResponse.verificationSummary,
      totalUsage: aiResponse.totalUsage,
    };
  } catch (err) {
    await db.collection<ObjectiveDoc>("objectives").updateOne(
      { _id: objective._id, organizationId: principal.organizationId },
      { $set: { status: "FAILED", updatedAt: new Date() }, $inc: { version: 1 } },
    );
    throw err;
  }
}

/**
 * Claims the next eligible queued job using atomic MongoDB findOneAndUpdate with lease expiration.
 * Prevents two workers from executing the same job concurrently.
 */
export async function claimNextQueuedJob(workerId: string, leaseDurationMs = 60000): Promise<JobQueueDoc | null> {
  const db = getDb();
  const now = new Date();
  const leaseExpiresAt = new Date(now.getTime() + leaseDurationMs);

  return db.collection<JobQueueDoc>("jobQueue").findOneAndUpdate(
    {
      $or: [
        { status: "QUEUED", nextRunAt: { $lte: now } },
        { status: "LEASED", leaseExpiresAt: { $lte: now } },
      ],
      $expr: { $lt: ["$attempt", "$maxAttempts"] },
    },
    {
      $set: {
        status: "LEASED",
        lockedBy: workerId,
        leaseExpiresAt,
        updatedAt: now,
      },
      $inc: { attempt: 1 },
    },
    { sort: { nextRunAt: 1 }, returnDocument: "after" },
  );
}
