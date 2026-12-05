// Loads the synthetic switchgear example into a running Forge and runs it end to end.
// Usage: node scripts/dev/seed-demo.mjs [--setup-only]
// Env: FORGE_API_URL, SEED_EMAIL, SEED_PASSWORD (a throwaway local demo account is created).
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const base = `${process.env.FORGE_API_URL ?? "http://localhost:4000"}/v1`;
const dir = new URL("../../samples/switchgear-480v/", import.meta.url);
const data = JSON.parse(readFileSync(new URL("project.json", dir), "utf8"));
const setupOnly = process.argv.includes("--setup-only");
let token;

async function api(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { "content-type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text}`);
  return JSON.parse(text);
}

async function upload(projectId, packageId, file, documentType, vendorId) {
  const bytes = readFileSync(new URL(file, dir));
  const slot = await api("POST", `/projects/${projectId}/documents/upload-url`, {
    fileName: file, mimeType: "application/pdf", sizeBytes: bytes.length, documentType, packageId, ...(vendorId && { vendorId }),
  });
  const put = await fetch(slot.uploadUrl, { method: "PUT", headers: { "content-type": "application/pdf" }, body: bytes });
  if (!put.ok) throw new Error(`S3 upload of ${file} -> ${put.status} ${await put.text()}`);
  const done = await api("POST", `/documents/${slot.documentId}/complete-upload`, { documentVersionId: slot.documentVersionId });
  console.log(`  ${file}: ${done.processingStatus}${done.warnings?.length ? ` (${done.warnings.join(", ")})` : ""}`);
  if (done.processingStatus !== "READY") throw new Error(`${file} did not process: ${done.error ?? "unknown error"}`);
  return slot.documentVersionId;
}

const stamp = Date.now().toString(36);
const email = process.env.SEED_EMAIL ?? `demo-${stamp}@example.com`;
const password = process.env.SEED_PASSWORD ?? randomBytes(9).toString("base64url");

console.log("1. Register organisation");
({ accessToken: token } = await api("POST", "/auth/register", {
  organizationName: "Forge Demo Co", organizationSlug: `forge-demo-${stamp}`, email, displayName: "Demo Manager", password,
}));

console.log("2. Project, package, vendors");
const project = await api("POST", "/projects", data.project);
const pkg = await api("POST", `/projects/${project._id}/packages`, data.package);

console.log("3. Documents and bids");
await upload(project._id, pkg._id, data.spec.file, "TECHNICAL_SPECIFICATION");
for (const v of data.vendors) {
  const vendor = await api("POST", "/vendors", { name: v.name });
  const versionId = await upload(project._id, pkg._id, v.bidFile, "BID_SUBMISSION", vendor._id);
  if (v.certificateFile) await upload(project._id, pkg._id, v.certificateFile, "CERTIFICATE", vendor._id);
  await api("POST", `/packages/${pkg._id}/bids`, {
    vendorId: vendor._id, documentVersionIds: [versionId], currency: data.package.currency,
    paymentTerms: v.paymentTerms, validityDays: v.validityDays, leadTimeWeeks: v.leadTimeWeeks,
    exclusions: v.exclusions, assumptions: v.assumptions, lineItems: v.lineItems,
  });
}

if (!setupOnly) {
  console.log("4. Run objective");
  const objective = await api("POST", "/objectives", {
    projectId: project._id, packageId: pkg._id, title: data.objective.title, rawRequest: data.objective.request,
  });
  const started = Date.now();
  const run = await api("POST", `/objectives/${objective._id}/execute`);
  const { items: findings } = await api("GET", `/objectives/${objective._id}/findings`);
  console.log(`  ${findings.length} findings, ${findings.filter((f) => f.requiresHumanReview).length} need human review`);
  console.log(`  ${Date.now() - started} ms, usage ${JSON.stringify(run.totalUsage)}`);
  for (const f of findings) console.log(`  [${f.severity} ${f.assessment} ${f.confidence}] ${f.claim}`);

  console.log("5. Approve and report");
  await api("POST", `/approvals/${run.approvalId}/decision`, { decision: "APPROVED", comments: "Seed script approval" });
  const report = await api("POST", `/objectives/${objective._id}/reports`);
  const pdf = await fetch(`${base}/reports/${report._id}/pdf`, { headers: { authorization: `Bearer ${token}` } });
  if (!pdf.ok) throw new Error(`Report download -> ${pdf.status}`);
  const out = new URL("../../video/out/", import.meta.url);
  (await import("node:fs")).mkdirSync(out, { recursive: true });
  writeFileSync(new URL("forge-report.pdf", out), Buffer.from(await pdf.arrayBuffer()));
  console.log("  report saved to video/out/forge-report.pdf");
}

console.log(`\nDone. Sign in at http://localhost:3000 with\n  email: ${email}\n  password: ${password}`);
