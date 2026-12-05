#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod";
import { api } from "./forge-client.js";

const MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".csv": "text/csv",
  ".txt": "text/plain",
};

const id = z.string().regex(/^[a-f0-9]{24}$/i, "Expected a 24 character Forge id");

const result = (data: object) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  structuredContent: data as Record<string, unknown>,
});

const SOURCE_NOTES: Record<string, string> = {
  USER_PROVIDED: "From the bid record entered in Forge, not quoted from the document.",
  DERIVED: "Not found word for word in the document.",
};

/** Adds real document names to evidence references so a caller can cite them. */
async function findingsWithSources(objectiveId: string) {
  const objective = await api("GET", `/objectives/${objectiveId}`);
  const [findings, documents, vendors] = await Promise.all([
    api("GET", `/objectives/${objectiveId}/findings`),
    api("GET", `/projects/${objective.projectId}/documents`),
    api("GET", "/vendors"),
  ]);
  const names = new Map<string, string>(documents.items.map((d: any) => [d._id, d.name]));
  return findings.items.map((f: any) => ({
    ...f,
    // Agents write vendor ids into the text; name the vendor without rewriting what they said.
    vendorName: vendors.items.find((v: any) => f.subject.includes(v._id) || f.claim.includes(v._id))?.name ?? null,
    evidenceRefs: f.evidenceRefs.map((e: any) => ({
      ...e,
      documentName: names.get(e.documentId) ?? null,
      ...(SOURCE_NOTES[e.sourceType] && { note: SOURCE_NOTES[e.sourceType] }),
    })),
  }));
}

function createServer(): McpServer {
  const server = new McpServer({ name: "forge", version: "0.1.0" });
  const read = { readOnlyHint: true };

  server.registerTool(
    "list_projects",
    { description: "List Forge construction projects.", inputSchema: z.object({}), annotations: read },
    async () => result(await api("GET", "/projects?limit=100")),
  );

  server.registerTool(
    "list_packages",
    { description: "List procurement packages in a project.", inputSchema: z.object({ projectId: id }), annotations: read },
    async ({ projectId }) => result(await api("GET", `/projects/${projectId}/packages`)),
  );

  server.registerTool(
    "list_bids",
    {
      description: "List bids for a package with vendor names and deterministic totals.",
      inputSchema: z.object({ packageId: id }),
      annotations: read,
    },
    async ({ packageId }) => {
      const [bids, vendors] = await Promise.all([api("GET", `/packages/${packageId}/bids`), api("GET", "/vendors")]);
      const names = new Map<string, string>(vendors.items.map((v: any) => [v._id, v.name]));
      return result({ items: bids.items.map((b: any) => ({ ...b, vendorName: names.get(b.vendorId) ?? null })) });
    },
  );

  server.registerTool(
    "upload_document",
    {
      description: "Upload a local PDF, DOCX, XLSX, CSV or TXT file to a project and extract its text.",
      inputSchema: z.object({
        projectId: id,
        filePath: z.string().min(1),
        documentType: z.enum([
          "TECHNICAL_SPECIFICATION", "BID_SUBMISSION", "DATASHEET", "SCHEDULE", "CLARIFICATION", "CERTIFICATE", "OTHER",
        ]),
        packageId: id.optional(),
        vendorId: id.optional(),
      }),
    },
    async ({ projectId, filePath, documentType, packageId, vendorId }) => {
      const mimeType = MIME[extname(filePath).toLowerCase()];
      if (!mimeType) throw new Error(`Unsupported file type. Use one of: ${Object.keys(MIME).join(", ")}`);
      const bytes = await readFile(filePath);
      const slot = await api("POST", `/projects/${projectId}/documents/upload-url`, {
        fileName: basename(filePath), mimeType, sizeBytes: bytes.length, documentType, packageId, vendorId,
      });
      const put = await fetch(slot.uploadUrl, { method: "PUT", headers: { "content-type": mimeType }, body: bytes });
      if (!put.ok) throw new Error(`Storage upload failed (${put.status})`);
      return result(
        await api("POST", `/documents/${slot.documentId}/complete-upload`, { documentVersionId: slot.documentVersionId }),
      );
    },
  );

  server.registerTool(
    "run_objective",
    {
      description:
        "Run the Forge specialist agents on a procurement package, from a plain English job. Returns the synthesis, " +
        "findings with sources and confidence, and an approvalId. The result is a recommendation that a human must review.",
      inputSchema: z.object({
        projectId: id,
        packageId: id,
        title: z.string().min(3).max(200),
        request: z.string().min(10).max(5000),
      }),
    },
    async ({ projectId, packageId, title, request }) => {
      const objective = await api("POST", "/objectives", { projectId, packageId, title, rawRequest: request });
      const started = Date.now();
      const execution = await api("POST", `/objectives/${objective._id}/execute`);
      return result({
        ...execution,
        wallClockMs: Date.now() - started,
        findings: await findingsWithSources(objective._id),
        handoff: "A human approver must decide on approvalId before any award.",
      });
    },
  );

  server.registerTool(
    "get_execution_status",
    {
      description: "Get tasks, agent runs, models used, cost and duration for an objective.",
      inputSchema: z.object({ objectiveId: id }),
      annotations: read,
    },
    async ({ objectiveId }) => result(await api("GET", `/objectives/${objectiveId}/execution`)),
  );

  server.registerTool(
    "get_findings",
    {
      description:
        "Get findings with confidence, human review flags and document sources, plus the warnings and open " +
        "questions the run reported. Read the warnings before relying on any finding.",
      inputSchema: z.object({ objectiveId: id }),
      annotations: read,
    },
    async ({ objectiveId }) => {
      const [items, run] = await Promise.all([findingsWithSources(objectiveId), api("GET", `/objectives/${objectiveId}`)]);
      return result({
        items,
        warnings: run.synthesis?.warnings ?? null, // null means this run did not record them
        openQuestions: run.synthesis?.unknowns ?? null,
        verificationSummary: run.verificationSummary ?? null,
        totalUsage: run.totalUsage ?? null,
      });
    },
  );

  server.registerTool(
    "list_pending_approvals",
    { description: "List approvals waiting for a human decision.", inputSchema: z.object({}), annotations: read },
    async () => result(await api("GET", "/approvals?status=PENDING")),
  );

  server.registerTool(
    "decide_approval",
    {
      description:
        "Record a human decision on a recommendation. This cannot be undone. Only call it after the user has " +
        "explicitly told you which decision to record.",
      inputSchema: z.object({
        approvalId: id,
        decision: z.enum(["APPROVED", "REJECTED", "CHANGES_REQUESTED"]),
        comments: z.string().max(2000).optional(),
        confirmedByHuman: z.literal(true).describe("Must be true: the user confirmed this exact decision."),
      }),
      annotations: { destructiveHint: true },
    },
    async ({ approvalId, decision, comments }) =>
      result(await api("POST", `/approvals/${approvalId}/decision`, { decision, comments })),
  );

  server.registerTool(
    "generate_report",
    { description: "Generate a versioned PDF report for an objective.", inputSchema: z.object({ objectiveId: id }) },
    async ({ objectiveId }) => result(await api("POST", `/objectives/${objectiveId}/reports`)),
  );

  return server;
}

void serveStdio(createServer);
console.error("forge MCP server running on stdio");
