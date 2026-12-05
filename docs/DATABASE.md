# Forge — Database and Data Model

**Version:** 1.0  
**Primary application database:** MongoDB Atlas  
**File storage:** AWS S3  
**Vector store:** Qdrant (proposed; confirmation pending)

---

## 1. Data design principles

1. **Tenant isolation first:** every tenant-owned document carries `organizationId`.
2. **Project scope:** project-specific records carry `projectId`.
3. **Canonical metadata:** MongoDB owns business metadata; S3 owns file bytes; Qdrant owns searchable vectors.
4. **Versioning:** documents, reports, schemas, and important evaluations are versioned.
5. **Auditability:** preserve who did what, when, and against which version.
6. **Recoverability:** persist objective, task, and agent-run state independently of a live process.
7. **Bounded embedding payloads:** store references and metadata in Qdrant, not the only copy of source content.
8. **No implicit trust:** retrieval filters complement, but never replace, authorization checks.

## 2. Entity relationship overview

```text
Organization
 ├── Membership ── User
 └── Project
      ├── ProcurementPackage
      │    ├── Vendor
      │    └── Bid / BidSubmission (recommended structured extension)
      ├── Document ── DocumentVersion
      │                 └── ExtractedChunk / Table
      └── Objective
           ├── Task
           │    └── AgentRun
           ├── Finding ── EvidenceReference
           ├── Approval
           └── Report
AuditLog records important actions across these entities.
```

## 3. Collection catalog

| Collection | Purpose |
|---|---|
| `organizations` | Tenant root and organization settings |
| `users` | User identity profile; credentials may be delegated to an auth provider |
| `memberships` | User-to-organization membership and role |
| `projects` | Construction project metadata |
| `procurementPackages` | Procurement scope, package type, criteria, and status |
| `vendors` | Supplier identity and project/organization relationship |
| `documents` | Logical document record |
| `documentVersions` | Immutable uploaded versions and processing state |
| `extractedArtifacts` | Structured extraction output and storage references |
| `objectives` | User's durable request and lifecycle state |
| `tasks` | Planned units of work and dependency graph |
| `agentRuns` | Individual specialist execution attempts |
| `findings` | Structured conclusions from agents or synthesis |
| `approvals` | Human review and decision records |
| `reports` | Generated report metadata and S3 artifact references |
| `auditLogs` | Append-only business/security event history |

A separate `bids` / `bidLineItems` model is recommended before building robust commercial comparison. Do not bury all normalized bid values in unstructured agent text.

## 4. Common document conventions

Example common fields:
```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "projectId": "ObjectId",
  "createdAt": "ISODate",
  "updatedAt": "ISODate",
  "createdBy": "ObjectId",
  "schemaVersion": 1
}
```

Not every collection needs every field. `projectId` is omitted for organization-wide records. Use UTC timestamps. Prefer MongoDB ObjectIds internally and stable public IDs only where exposure is needed. Validate all input at API boundaries.

## 5. Collection specifications

### 5.1 organizations
```json
{
  "_id": "ObjectId",
  "name": "Northstar Construction",
  "slug": "northstar-construction",
  "status": "ACTIVE",
  "plan": "DEVELOPMENT",
  "settings": {
    "defaultCurrency": "USD",
    "timezone": "UTC",
    "retentionDays": 365
  },
  "createdAt": "ISODate",
  "updatedAt": "ISODate"
}
```
Indexes: unique `{ slug: 1 }`; `{ status: 1 }`.

### 5.2 users and memberships
`users` contains profile identity; `memberships` is the authorization relationship.
```json
{
  "_id": "ObjectId",
  "email": "person@example.com",
  "displayName": "Example User",
  "status": "ACTIVE",
  "createdAt": "ISODate"
}
```
```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "userId": "ObjectId",
  "role": "PROCUREMENT_MANAGER",
  "projectIds": ["ObjectId"],
  "status": "ACTIVE",
  "createdAt": "ISODate"
}
```
Indexes: unique `{ organizationId: 1, userId: 1 }`; `{ userId: 1, status: 1 }`; `{ organizationId: 1, role: 1 }`.

Suggested roles: `ORG_ADMIN`, `PROJECT_MANAGER`, `PROCUREMENT_MANAGER`, `ENGINEER`, `APPROVER`, `VIEWER`. Project-specific grants may be required; define the permission matrix before production.

### 5.3 projects
```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "name": "North Campus Data Center",
  "code": "NCDC-01",
  "description": "New data-center construction",
  "location": { "country": "US", "region": "..." },
  "status": "ACTIVE",
  "createdBy": "ObjectId",
  "createdAt": "ISODate",
  "updatedAt": "ISODate"
}
```
Indexes: `{ organizationId: 1, status: 1, updatedAt: -1 }`; unique `{ organizationId: 1, code: 1 }` where code is required.

### 5.4 procurementPackages
```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "projectId": "ObjectId",
  "name": "11 kV Switchgear",
  "packageType": "SWITCHGEAR",
  "scope": "Supply, testing and commissioning...",
  "currency": "USD",
  "requiredOnSiteDate": "ISODate",
  "evaluationCriteria": [
    { "key": "technical_compliance", "weight": 0.45 },
    { "key": "evaluated_price", "weight": 0.35 },
    { "key": "delivery_risk", "weight": 0.20 }
  ],
  "status": "OPEN",
  "createdAt": "ISODate",
  "updatedAt": "ISODate"
}
```
Validate that weights sum to 1 when weighted scoring is enabled. Store the evaluation-criteria version used for each report.

### 5.5 vendors and bids
Vendor records should be organization-scoped unless a deliberate shared vendor directory is designed with separate access controls.
```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "name": "Example Electrical Systems",
  "aliases": ["Example ES"],
  "qualificationStatus": "UNDER_REVIEW",
  "createdAt": "ISODate",
  "updatedAt": "ISODate"
}
```
Recommended `bids` collection:
```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "projectId": "ObjectId",
  "packageId": "ObjectId",
  "vendorId": "ObjectId",
  "documentVersionIds": ["ObjectId"],
  "currency": "USD",
  "submittedAt": "ISODate",
  "status": "RECEIVED",
  "normalizationStatus": "PENDING",
  "createdAt": "ISODate"
}
```
Recommended `bidLineItems` collection:
```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "projectId": "ObjectId",
  "packageId": "ObjectId",
  "bidId": "ObjectId",
  "description": "Switchgear panel",
  "quantity": 1,
  "unit": "lot",
  "unitPrice": 125000,
  "totalPrice": 125000,
  "currency": "USD",
  "inclusions": [],
  "exclusions": [],
  "sourceRefs": [],
  "normalizationStatus": "REVIEW_REQUIRED"
}
```
Use Decimal128 or integer minor currency units for money; never use binary floating point for financial totals. Preserve original quoted amount/currency and normalized amount separately when FX conversion is introduced.

### 5.6 documents and documentVersions
Logical document:
```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "projectId": "ObjectId",
  "packageId": "ObjectId",
  "name": "Vendor A Technical Offer.pdf",
  "documentType": "BID_SUBMISSION",
  "currentVersionId": "ObjectId",
  "createdBy": "ObjectId",
  "createdAt": "ISODate"
}
```
Immutable version:
```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "projectId": "ObjectId",
  "documentId": "ObjectId",
  "version": 2,
  "s3": {
    "bucket": "private-bucket",
    "key": "org/project/document/version-2/original.pdf"
  },
  "mimeType": "application/pdf",
  "sizeBytes": 123456,
  "sha256": "hex",
  "processingStatus": "QUEUED",
  "extractionVersion": "extractor-v1",
  "uploadedBy": "ObjectId",
  "uploadedAt": "ISODate",
  "processedAt": null
}
```
Indexes: `{ organizationId: 1, projectId: 1, documentId: 1, version: -1 }`; unique `{ documentId: 1, version: 1 }`; `{ organizationId: 1, processingStatus: 1 }`.

### 5.7 extractedArtifacts
Store larger extraction JSON in S3 and retain a compact MongoDB manifest:
```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "projectId": "ObjectId",
  "documentVersionId": "ObjectId",
  "artifactType": "LAYOUT_EXTRACTION",
  "s3Key": "org/.../extraction.json",
  "status": "READY",
  "pageCount": 42,
  "createdAt": "ISODate"
}
```
Chunk records may be stored in MongoDB initially or as a separate collection if volume justifies it. Every chunk must retain `organizationId`, `projectId`, `documentId`, `documentVersionId`, page/section, chunk index, and content checksum.

### 5.8 objectives
```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "projectId": "ObjectId",
  "packageId": "ObjectId",
  "createdBy": "ObjectId",
  "title": "Evaluate switchgear bids",
  "rawRequest": "Compare the submitted bids...",
  "normalizedObjective": {
    "goal": "Evaluate bids against technical and commercial criteria",
    "constraints": [],
    "acceptanceCriteria": [],
    "missingInformation": []
  },
  "status": "SUBMITTED",
  "executionId": "string",
  "idempotencyKey": "string",
  "schemaVersion": 1,
  "createdAt": "ISODate",
  "updatedAt": "ISODate"
}
```
Indexes: `{ organizationId: 1, projectId: 1, status: 1, createdAt: -1 }`; unique `{ organizationId: 1, idempotencyKey: 1 }` when supplied.

### 5.9 tasks
```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "projectId": "ObjectId",
  "objectiveId": "ObjectId",
  "taskKey": "compare-bid-prices",
  "agentType": "BID_ANALYSIS",
  "description": "Normalize and compare commercial submissions",
  "dependsOn": ["task-key-or-id"],
  "acceptanceCriteria": [],
  "status": "PENDING",
  "attempt": 0,
  "maxAttempts": 2,
  "budget": { "maxTokens": 12000, "maxCostUsd": 0.20 },
  "createdAt": "ISODate",
  "updatedAt": "ISODate"
}
```
Indexes: unique `{ objectiveId: 1, taskKey: 1 }`; `{ organizationId: 1, objectiveId: 1, status: 1 }`.

### 5.10 agentRuns
```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "projectId": "ObjectId",
  "objectiveId": "ObjectId",
  "taskId": "ObjectId",
  "agentId": "SPECIFICATION_COMPLIANCE",
  "status": "SUCCEEDED",
  "attempt": 1,
  "modelProvider": "provider-name",
  "modelName": "model-name",
  "promptVersion": "spec-agent-v1",
  "inputHash": "sha256",
  "outputArtifactRef": "ObjectId-or-S3-key",
  "usage": { "inputTokens": 0, "outputTokens": 0, "estimatedCostUsd": 0 },
  "durationMs": 0,
  "startedAt": "ISODate",
  "completedAt": "ISODate"
}
```
Do not store secrets or unrestricted raw prompts in logs. Apply retention and access rules to sensitive execution payloads.

### 5.11 findings
```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "projectId": "ObjectId",
  "objectiveId": "ObjectId",
  "taskId": "ObjectId",
  "agentRunId": "ObjectId",
  "category": "TECHNICAL_COMPLIANCE",
  "subject": "Rated short-circuit withstand current",
  "claim": "The offered value meets the stated minimum",
  "assessment": "COMPLIANT",
  "confidence": 0.82,
  "limitations": [],
  "evidenceRefs": [
    {
      "documentId": "ObjectId",
      "documentVersionId": "ObjectId",
      "page": 18,
      "section": "Technical data",
      "quote": "Source excerpt...",
      "sourceType": "DIRECT"
    }
  ],
  "verificationStatus": "PENDING",
  "createdAt": "ISODate"
}
```
Confidence is a calibrated system metric, not a model's unsupported self-rating. Evidence excerpts should be minimized and access-controlled.

### 5.12 approvals
```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "projectId": "ObjectId",
  "objectiveId": "ObjectId",
  "reportId": "ObjectId",
  "approvalType": "RECOMMENDATION_REVIEW",
  "status": "PENDING",
  "requestedFromRole": "APPROVER",
  "decision": null,
  "comments": null,
  "requestedAt": "ISODate",
  "decidedBy": null,
  "decidedAt": null
}
```
Indexes: `{ organizationId: 1, status: 1, requestedAt: -1 }`; `{ objectiveId: 1, requestedAt: -1 }`.

### 5.13 reports
```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "projectId": "ObjectId",
  "objectiveId": "ObjectId",
  "version": 1,
  "status": "READY",
  "s3Key": "org/.../report-v1.pdf",
  "contentHash": "sha256",
  "generatedAt": "ISODate",
  "generatedBy": "SYSTEM"
}
```
Reports should be immutable versions. A regenerated report creates a new version.

### 5.14 auditLogs
```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "actorType": "USER",
  "actorId": "ObjectId",
  "action": "OBJECTIVE_SUBMITTED",
  "resourceType": "OBJECTIVE",
  "resourceId": "ObjectId",
  "projectId": "ObjectId",
  "requestId": "string",
  "metadata": {},
  "createdAt": "ISODate"
}
```
Append-only at the application level. Restrict update/delete privileges. For stronger tamper resistance, consider exporting to immutable archival storage later.

## 6. Qdrant vector payload design

Each point should contain a vector plus metadata such as:
```json
{
  "organization_id": "org-id",
  "project_id": "project-id",
  "document_id": "document-id",
  "document_version_id": "version-id",
  "chunk_id": "chunk-id",
  "page": 12,
  "section": "Electrical characteristics",
  "document_type": "TECHNICAL_SPECIFICATION",
  "content_hash": "sha256"
}
```
Payload filters must include organization and project scope. Before returning source content, the application must re-check authorization and fetch canonical metadata. On document replacement/deletion, invalidate or supersede old vectors according to retention policy.

## 7. Indexing and query patterns

Important indexes:
- Tenant/project/status/time for project and objective lists.
- Unique organization/user membership.
- Unique document/version.
- Unique objective/task key.
- Objective/status/task status for execution dashboards.
- Approval queue by organization/status/time.
- Audit history by organization/resource/time.

Avoid unbounded array growth in a single document. Keep tasks, findings, and audit events in their own collections. Use pagination and projection to avoid loading large artifacts into API responses.

## 8. Data consistency and transaction boundaries

- Use MongoDB transactions only where multiple related business records must change atomically and the deployment supports them.
- Persist objective before queue dispatch; use an outbox pattern or equivalent durable dispatch record to avoid a saved objective with a lost job.
- Treat queue delivery as at-least-once and make consumers idempotent.
- Use optimistic concurrency/version fields for objective lifecycle and approval decisions.
- Do not update a completed report in place.
- Store money as Decimal128 or integer minor units; preserve original currency and source amount.
- Store timestamps in UTC; display in the user's configured timezone.

## 9. Retention, privacy, and deletion

Define retention by organization policy and applicable law before production. Deletion must cover:
- MongoDB records and references.
- S3 originals, versions, extracted artifacts, and reports.
- Qdrant vectors.
- Queue payloads and workflow checkpoints.
- Backups according to documented expiry.
- Logs and analytics where deletion is legally required.

Do not claim full deletion until all governed stores and backup lifecycle behavior are accounted for.

## 10. Initial permission model

| Role | Typical access |
|---|---|
| ORG_ADMIN | Manage organization, memberships, settings, all org projects |
| PROJECT_MANAGER | Manage assigned projects, objectives, project records |
| PROCUREMENT_MANAGER | Manage packages, bids, vendor records, analysis |
| ENGINEER | Read project docs; review technical findings and exceptions |
| APPROVER | Review recommendations and record approval decisions |
| VIEWER | Read-only access to explicitly assigned projects |

This is a starting matrix, not a final authorization specification. Resolve overlapping roles and project-level access before implementation.

## 11. Implementation order

1. Implement organization, user, membership, and project collections.
2. Add procurement packages and role-aware access.
3. Add document/documentVersion metadata and S3 integration.
4. Add objectives, tasks, and execution records.
5. Add findings/evidence references.
6. Add approvals, reports, and audit events.
7. Add vector payloads only after extraction and access-control tests exist.
8. Add bid and line-item normalization before advanced commercial evaluation.
