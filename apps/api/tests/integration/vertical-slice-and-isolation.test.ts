import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { connectToDatabase, disconnectFromDatabase, getDb } from "../../src/database/connection.js";
import { ensureDatabaseIndexes } from "../../src/database/indexes/ensure-indexes.js";
import {
  setAiServiceClient,
  type AiServiceClient,
  type ObjectiveExecutionPayload,
} from "../../src/integrations/ai-service/ai-client.js";
import {
  InMemoryStorageProvider,
  setStorageProvider,
} from "../../src/integrations/storage/storage-provider.js";
import { claimNextQueuedJob } from "../../src/modules/objectives/objectives.service.js";

let mongod: MongoMemoryServer;
let app: ReturnType<typeof createApp>;
let storage: InMemoryStorageProvider;

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  mongod = await MongoMemoryServer.create();
  const db = await connectToDatabase(mongod.getUri(), "forge_test");
  await ensureDatabaseIndexes(db);

  storage = new InMemoryStorageProvider();
  setStorageProvider(storage);

  const mockAi: AiServiceClient = {
    async processDocument(payload) {
      return {
        documentId: payload.documentId,
        documentVersionId: payload.documentVersionId,
        status: "READY",
        pageCount: 1,
        extractedText: "Main horizontal busbar 4000A continuous at 480V, 65kA withstand.",
        pages: [
          {
            page: 1,
            section: "2.1 Electrical Ratings",
            text: "Main horizontal busbar 4000A continuous at 480V, 65kA withstand.",
          },
        ],
        warnings: [],
      };
    },
    async executeObjective(payload: ObjectiveExecutionPayload) {
      const firstDoc = payload.authorizedDocuments[0]!;
      return {
        objectiveId: payload.objectiveId,
        executionId: payload.executionId,
        status: "AWAITING_HUMAN_REVIEW",
        plan: {
          schemaVersion: "1.0",
          objectiveId: payload.objectiveId,
          maxParallel: 3,
          totalBudgetUsd: 0.55,
          tasks: [
            {
              taskKey: "analyze-bids",
              agentType: "BID_ANALYSIS",
              description: "Compare switchgear bids",
              dependsOn: [],
              acceptanceCriteria: ["Deterministic totals"],
              maxTokens: 8000,
              maxCostUsd: 0.25,
            },
            {
              taskKey: "check-spec-compliance",
              agentType: "SPECIFICATION_COMPLIANCE",
              description: "Check technical compliance",
              dependsOn: [],
              acceptanceCriteria: ["Evidence-backed"],
              maxTokens: 10000,
              maxCostUsd: 0.3,
            },
          ],
        },
        agentResults: [
          {
            schemaVersion: "1.0",
            taskId: "analyze-bids",
            objectiveId: payload.objectiveId,
            projectId: payload.projectId,
            packageId: payload.packageId,
            agentId: "BID_ANALYSIS",
            agentVersion: "1.0.0",
            status: "SUCCEEDED",
            summary: "Compared 2 switchgear bids.",
            findings: [
              {
                findingId: "bid-001",
                category: "COMMERCIAL_COMPARISON",
                subject: "Evaluated base price",
                claim: "Vendor A quoted USD 125000.00 vs Vendor B USD 140000.00.",
                assessment: "COMPLIANT",
                severity: "INFO",
                confidence: 0.98,
                evidence: [
                  {
                    documentId: firstDoc.documentId,
                    documentVersionId: firstDoc.documentVersionId,
                    page: 1,
                    section: "Commercial Summary",
                    excerpt: "Vendor A base price USD 125,000.00",
                    sourceType: "DIRECT",
                  },
                ],
                limitations: [],
                isInference: false,
                requiresHumanReview: false,
              },
            ],
            warnings: [],
            unknowns: [],
            requiresHumanReview: true,
            executionMetadata: {
              provider: "mock",
              model: "mock-deterministic-v1",
              promptVersion: "bid-v1",
              durationMs: 10,
              inputTokens: 100,
              outputTokens: 50,
              estimatedCostUsd: 0,
            },
          },
        ],
        synthesis: {
          executiveSummary: "Vendor A is lowest compliant base bid.",
          requiresHumanApproval: true,
        },
        verificationSummary: {
          verifiedCount: 1,
          rejectedCount: 0,
          needsHumanReviewCount: 0,
          conflicts: [],
        },
        totalUsage: { inputTokens: 100, outputTokens: 50, estimatedCostUsd: 0 },
      };
    },
    async resumeExecution() {
      throw new Error("Not called in this test");
    },
  };
  setAiServiceClient(mockAi);

  app = createApp();
});

afterAll(async () => {
  await disconnectFromDatabase();
  if (mongod) {
    await mongod.stop();
  }
});

describe("Forge Full Vertical Slice & Tenant Isolation", () => {
  it("completes Project -> Switchgear Package -> Upload -> Objective -> Execute -> Approval -> PDF Report and blocks cross-tenant access", async () => {
    // 1. Register Org A
    const regA = await request(app).post("/v1/auth/register").send({
      organizationName: "Northstar Construction",
      organizationSlug: "northstar",
      email: "admin@northstar.test",
      displayName: "Alice Admin",
      password: "StrongPassword123!",
    });
    expect(regA.status).toBe(201);
    const tokenA = regA.body.accessToken as string;

    // 2. Register Org B (attacker/other tenant)
    const regB = await request(app).post("/v1/auth/register").send({
      organizationName: "Rival Builders",
      organizationSlug: "rival",
      email: "admin@rival.test",
      displayName: "Bob Rival",
      password: "StrongPassword123!",
    });
    expect(regB.status).toBe(201);
    const tokenB = regB.body.accessToken as string;

    // 3. Create Project in Org A
    const projRes = await request(app)
      .post("/v1/projects")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        name: "North Campus Data Center",
        code: "NCDC-01",
        description: "Switchgear evaluation project",
      });
    expect(projRes.status).toBe(201);
    const projectId = projRes.body._id as string;

    // Cross-tenant check: Org B cannot read Org A's project
    const crossProj = await request(app)
      .get(`/v1/projects/${projectId}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(crossProj.status).toBe(404);

    // 4. Create 480V Switchgear Package
    const pkgRes = await request(app)
      .post(`/v1/projects/${projectId}/packages`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        name: "480V Main Switchgear",
        packageType: "SWITCHGEAR",
        scope: "Supply and test 480V 4000A switchgear",
        currency: "USD",
      });
    expect(pkgRes.status).toBe(201);
    const packageId = pkgRes.body._id as string;

    // 5. Create Vendors & Bids with deterministic line-item math
    const v1 = await request(app)
      .post("/v1/vendors")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ name: "Apex Power Systems" });
    expect(v1.status).toBe(201);

    const bid1 = await request(app)
      .post(`/v1/packages/${packageId}/bids`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        vendorId: v1.body._id,
        currency: "USD",
        leadTimeWeeks: 14,
        lineItems: [
          { description: "480V Switchboard", quantity: 1, unit: "lot", unitPrice: 120000 },
          { description: "Factory Witness Test", quantity: 1, unit: "lot", unitPrice: 5000 },
        ],
      });
    expect(bid1.status).toBe(201);
    expect(bid1.body.bid.quotedTotal).toBe("125000.00");

    // 6. Upload Specification Document
    const specContent = Buffer.from("%PDF-1.4\n480V 4000A Switchgear Specification\n%%EOF");
    const uploadSlot = await request(app)
      .post(`/v1/projects/${projectId}/documents/upload-url`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        packageId,
        fileName: "480V-Spec.pdf",
        mimeType: "application/pdf",
        sizeBytes: specContent.length,
        documentType: "TECHNICAL_SPECIFICATION",
      });
    expect(uploadSlot.status).toBe(201);

    await storage.putObject({
      key: uploadSlot.body.key,
      body: specContent,
      contentType: "application/pdf",
    });

    const completeRes = await request(app)
      .post(`/v1/documents/${uploadSlot.body.documentId}/complete-upload`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ documentVersionId: uploadSlot.body.documentVersionId });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.processingStatus).toBe("READY");

    // 7. Submit Objective (and test idempotencyKey)
    const objRes1 = await request(app)
      .post("/v1/objectives")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        projectId,
        packageId,
        title: "Evaluate 480V Switchgear Bids",
        rawRequest: "Evaluate the supplier bids for the 480V switchgear package and recommend the strongest compliant option.",
        idempotencyKey: "idem-switchgear-001",
      });
    expect(objRes1.status).toBe(202);

    const objRes2 = await request(app)
      .post("/v1/objectives")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        projectId,
        packageId,
        title: "Evaluate 480V Switchgear Bids",
        rawRequest: "Evaluate the supplier bids for the 480V switchgear package and recommend the strongest compliant option.",
        idempotencyKey: "idem-switchgear-001",
      });
    expect(objRes2.body._id).toBe(objRes1.body._id);
    const objectiveId = objRes1.body._id as string;

    // 8. Test durable job queue lease claim
    const claimed = await claimNextQueuedJob("worker-test-1", 30000);
    expect(claimed).not.toBeNull();
    // Second worker cannot claim the same active lease
    const secondClaim = await claimNextQueuedJob("worker-test-2", 30000);
    expect(secondClaim).toBeNull();

    // 9. Execute Objective
    const execRes = await request(app)
      .post(`/v1/objectives/${objectiveId}/execute`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(execRes.status).toBe(200);

    // What the run reported is still there on a later read, and stays inside the tenant.
    const stored = await request(app)
      .get(`/v1/objectives/${objectiveId}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(stored.body.synthesis.executiveSummary).toBe("Vendor A is lowest compliant base bid.");
    expect(stored.body.verificationSummary.verifiedCount).toBe(1);
    expect(stored.body.totalUsage.inputTokens).toBe(100);
    const foreign = await request(app)
      .get(`/v1/objectives/${objectiveId}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(foreign.status).toBe(404);
    expect(execRes.body.status).toBe("AWAITING_HUMAN_REVIEW");
    const approvalId = execRes.body.approvalId as string;

    // Cross-tenant check: Org B cannot view findings or approve Org A's recommendation
    const crossFindings = await request(app)
      .get(`/v1/objectives/${objectiveId}/findings`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(crossFindings.status).toBe(404);

    const crossApprove = await request(app)
      .post(`/v1/approvals/${approvalId}/decision`)
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ decision: "APPROVED" });
    expect(crossApprove.status).toBe(404);

    // 10. Human Approval
    const approveRes = await request(app)
      .post(`/v1/approvals/${approvalId}/decision`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ decision: "APPROVED", comments: "Proceed with Vendor A award prep." });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.status).toBe("APPROVED");

    // 11. Generate and download PDF Report
    const reportRes = await request(app)
      .post(`/v1/objectives/${objectiveId}/reports`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(reportRes.status).toBe(201);
    const reportId = reportRes.body._id as string;

    const pdfRes = await request(app)
      .get(`/v1/reports/${reportId}/pdf`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers["content-type"]).toContain("application/pdf");
    expect(pdfRes.body.slice(0, 4).toString()).toBe("%PDF");

    // 12. Verify RBAC: VIEWER cannot create projects
    await request(app)
      .post("/v1/memberships")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        email: "viewer@northstar.test",
        displayName: "Victor Viewer",
        password: "StrongPassword123!",
        role: "VIEWER",
      });
    const viewerLogin = await request(app).post("/v1/auth/login").send({
      email: "viewer@northstar.test",
      password: "StrongPassword123!",
    });
    const viewerCreateProj = await request(app)
      .post("/v1/projects")
      .set("Authorization", `Bearer ${viewerLogin.body.accessToken}`)
      .send({ name: "Blocked", code: "BLK-1" });
    expect(viewerCreateProj.status).toBe(403);

    // Verify audit logs captured key lifecycle actions via the authenticated audit endpoint
    const auditRes = await request(app)
      .get("/v1/audit-logs")
      .set("Authorization", `Bearer ${tokenA}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.total).toBeGreaterThanOrEqual(5);
  });
});
