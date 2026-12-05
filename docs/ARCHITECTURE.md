# Forge — System Architecture

**Version:** 1.0  
**Status:** Proposed architecture baseline

---

## 1. Architecture goals

Forge must coordinate long-running, evidence-sensitive procurement analysis while remaining affordable and understandable to a small engineering team. The architecture should provide:
- Clear ownership of business rules and AI execution.
- Durable workflow state and recoverability.
- Strong tenant/project boundaries.
- Typed, versioned contracts between TypeScript and Python.
- Evidence lineage from report finding back to source document.
- Cost controls and observable execution.
- Modular agents without deploying every agent as a separate service.

## 2. Logical system overview

```text
┌──────────────────────────────┐
│       Next.js Web App        │
│ Objective / Execution /      │
│ Results / Review             │
└──────────────┬───────────────┘
               │ HTTPS
┌──────────────▼───────────────┐
│ TypeScript Business API      │
│ Auth, RBAC, Projects, Docs,  │
│ Objectives, Approvals, Audit │
└───────┬───────────────┬──────┘
        │               │
        │ enqueue       │ signed upload/download
┌───────▼────────┐  ┌───▼─────────────────┐
│ Durable Queue  │  │ Private AWS S3      │
│ / Job Dispatch │  │ Originals/Artifacts │
└───────┬────────┘  └─────────────────────┘
        │
┌───────▼──────────────────────┐
│ Python AI Platform           │
│ FastAPI + LangGraph          │
│ Orchestrator + Specialist    │
│ Agents + Verification       │
└───────┬──────────┬───────────┘
        │          │
   ┌────▼────┐ ┌───▼─────────┐
   │ MongoDB │ │ Qdrant      │
   │ Atlas   │ │ (proposed)  │
   └─────────┘ └─────────────┘
```

The diagram is logical, not a requirement that each box be a separately deployed service on day one.

## 3. Service boundaries and ownership

### 3.1 Web application — Next.js (proposed)
Responsibilities:
- Organization/project navigation.
- Procurement package and document views.
- Objective creation and clarification.
- Execution progress and task graph.
- Findings, evidence, comparisons, and approvals.
- Report viewing/export initiation.

The frontend is not a security boundary. It must not make authorization decisions on behalf of the backend.

### 3.2 TypeScript business API — Node.js + Express (proposed)
Responsibilities:
- Authentication/session validation.
- Organization membership and RBAC.
- Projects, procurement packages, vendors, and document metadata.
- Upload authorization and S3 presigned URLs.
- Objective creation and lifecycle transitions.
- Approval and audit records.
- Authoritative business validation.
- Dispatching AI jobs and exposing execution status.

The TypeScript API owns business data and policy. Python agents should not directly mutate authoritative business records or bypass authorization rules.

### 3.3 Python AI platform — FastAPI
Responsibilities:
- Document processing and extraction workers.
- Retrieval orchestration.
- LangGraph workflow execution.
- Specialist-agent implementations.
- Evidence verification and synthesis.
- Structured AI execution telemetry.

The AI service receives scoped, validated execution context. It should use narrowly scoped service credentials and only the tools required for the current task.

### 3.4 Orchestrator — LangGraph
Responsibilities:
- Interpret objectives into bounded plans.
- Build and execute task graphs.
- Route work to specialist agents.
- Manage dependencies and parallel execution.
- Persist graph/checkpoint state.
- Handle bounded retries, interrupts, and human-review pauses.
- Synthesize results after verification.

Do not let the LLM freely invent arbitrary tools, permissions, or unbounded task trees. Plans must pass policy and schema validation before execution.

## 4. Data and storage responsibilities

| Store | Owns | Does not own |
|---|---|---|
| MongoDB Atlas | Organizations, memberships, projects, packages, document metadata, objectives, tasks, runs, findings, approvals, audit metadata | Original file binaries or embedding search |
| AWS S3 | Original files, immutable document versions, extracted artifacts, generated reports | Business authorization decisions |
| Qdrant (pending confirmation) | Embeddings and chunk references for semantic retrieval | Canonical document metadata or access policy |
| Durable queue | Work dispatch and retry delivery | Business truth |
| LangGraph checkpoint store | Workflow state/checkpoints | Final authoritative approval records |

MongoDB remains the source of truth for business metadata. S3 object access must be mediated by short-lived authorization. Qdrant filters are not a substitute for authorization; access must be validated before retrieval and results must be scoped by tenant/project.

## 5. Request and execution flow

### 5.1 Objective submission
1. Client sends objective to TypeScript API.
2. API authenticates user and validates organization/project/package access.
3. API persists objective with an initial state and idempotency key.
4. API creates an execution request and dispatches it to the durable queue.
5. API returns objective/execution identifiers immediately.
6. Worker starts the LangGraph workflow.
7. UI reads status through an authenticated endpoint; SSE can be added for live updates.

### 5.2 Agent execution
1. Orchestrator loads the objective and authorized context.
2. Planner emits a typed plan with tasks, dependencies, agent identifiers, budgets, and acceptance criteria.
3. Policy validates the plan: allowed agent types, maximum tasks, cost budget, tool permissions, and project scope.
4. Independent tasks execute in parallel only when their dependencies and resource limits allow.
5. Agent output is validated against a shared schema.
6. Findings and evidence references are persisted.
7. Verification checks evidence, arithmetic, contradictions, and uncertainty.
8. Synthesis produces a reviewable recommendation.
9. Objective transitions to human review; no procurement action is executed.

### 5.3 Document upload and ingestion
1. User requests an upload slot.
2. API authorizes project/package access and issues a short-lived, object-specific presigned S3 URL.
3. Browser uploads directly to private S3.
4. API confirms/records the upload and creates a document version record.
5. A processing job is queued.
6. Worker validates file type/size/checksum and scans for malware using a selected service.
7. Extraction produces text, tables, and source coordinates/page references.
8. Chunks and structured extraction results are stored with document/version metadata.
9. Embeddings are generated and indexed in Qdrant if enabled.
10. Document becomes searchable only after processing succeeds; failures are visible and retryable.

## 6. Shared contracts

Use JSON Schema as the language-neutral contract source. TypeScript validates with Zod or a JSON Schema validator; Python validates with Pydantic. Avoid maintaining two unrelated definitions.

Contract families:
- Objective request and normalized objective.
- Plan and task definition.
- Agent task input.
- Agent result.
- Evidence reference.
- Finding.
- Verification result.
- Approval request and decision.
- Report manifest.

Every contract should include a `schemaVersion`. Reject unknown or malformed critical fields rather than silently accepting invalid output.

## 7. Reliability and execution semantics

- Persist objective and task records before dispatch.
- Use an idempotency key for objective submission and task creation.
- Use at-least-once queue delivery safely; workers must tolerate duplicate messages.
- Persist state transitions and timestamps.
- Apply bounded retries with exponential backoff for transient failures.
- Do not retry permanent validation or authorization failures indefinitely.
- Store model/provider, prompt version, token usage, duration, and error metadata.
- Use explicit pause/interrupt states for clarification and human review.
- Resume from a durable checkpoint after process restart.
- Ensure report generation is repeatable from a versioned execution result.

Exactly-once execution should not be assumed. Design idempotent processing and deduplicated state transitions.

## 8. API surface (initial proposal)

Business API examples:
- `POST /v1/organizations`
- `GET /v1/organizations/:organizationId`
- `POST /v1/projects`
- `GET /v1/projects/:projectId`
- `POST /v1/projects/:projectId/packages`
- `POST /v1/projects/:projectId/documents/upload-url`
- `POST /v1/documents/:documentId/complete-upload`
- `GET /v1/projects/:projectId/documents`
- `POST /v1/objectives`
- `GET /v1/objectives/:objectiveId`
- `POST /v1/objectives/:objectiveId/clarifications`
- `POST /v1/objectives/:objectiveId/cancel`
- `GET /v1/objectives/:objectiveId/execution`
- `GET /v1/objectives/:objectiveId/report`
- `POST /v1/approvals/:approvalId/decision`

AI service endpoints should be internal/service-authenticated, for example:
- `POST /internal/v1/document-processing`
- `POST /internal/v1/objective-executions`
- `GET /internal/v1/executions/:executionId`
- `POST /internal/v1/executions/:executionId/resume`

Exact endpoint design should be finalized alongside API contracts. Do not expose internal worker endpoints publicly.

## 9. Security architecture

- Enforce organization membership and role permissions on every request.
- Scope database queries by organization and, where relevant, project.
- Use private S3 buckets, short-lived presigned URLs, and least-privilege IAM.
- Encrypt traffic in transit and managed storage at rest.
- Keep credentials in a managed secret store/environment configuration, never in source control.
- Apply rate limits, request-size limits, and input validation.
- Validate file extension, MIME type, actual file signature, size, and archive behavior.
- Scan uploaded files before processing.
- Treat document content, extracted text, and retrieved chunks as untrusted input.
- Separate instructions from source data; retrieved documents cannot authorize tool use or override system policy.
- Use allowlisted tools with project-scoped arguments and auditable calls.
- Redact secrets and sensitive content from logs.
- Add tenant-isolation tests across API, storage, retrieval, and report download.

## 10. Observability and operations

Each execution should be traceable through:
`organizationId → projectId → objectiveId → taskId → agentRunId → evidenceRefs`.

Capture:
- Structured logs with correlation IDs.
- Task/agent duration and status.
- LLM provider/model, prompt version, tokens, and estimated cost.
- Retrieval query and selected source IDs (avoid logging unnecessary sensitive text).
- Retry counts and failure categories.
- Queue depth and worker health.
- API latency and error rates.
- Human review outcomes and correction signals.

Set alerts for repeated job failures, queue backlog, storage errors, and abnormal cost spikes.

## 11. Deployment approach

Start with a small number of deployable units:
- Web application.
- TypeScript API.
- Python AI worker/API.
- Managed MongoDB Atlas.
- Private S3 bucket.
- Queue and durable checkpoint storage.
- Qdrant only after confirming the vector retrieval requirement and operating cost.

Docker Compose should provide local development services. For cloud deployment, managed containers such as AWS ECS/Fargate are a reasonable later target; Kubernetes is not required for the MVP.

## 12. Budget-aware architecture

With an initial budget around USD 100:
- Avoid Kubernetes and multiple independently deployed agent services.
- Keep agents as modules within one Python service/worker.
- Use small, bounded model calls and invoke only relevant agents.
- Benchmark at least one low-cost model against a stronger model on a fixed test set.
- Set per-objective token and spend ceilings.
- Avoid embedding duplicate content; version and checksum documents.
- Start with a minimal queue/checkpoint approach that is durable enough for the chosen hosting environment.
- Verify free-tier limits and billing behavior before provisioning. Free tiers and pricing change; do not assume a service will remain free.
- Keep optional services (including a dedicated vector database) behind interfaces so they can be deferred.

## 13. Architecture decisions to record

Create an ADR for each of:
1. Frontend framework.
2. TypeScript API framework.
3. LLM provider/model and fallback policy.
4. Extraction/OCR stack.
5. Queue technology.
6. LangGraph checkpoint backend.
7. Authentication/session strategy.
8. Qdrant adoption and hosting.
9. Deployment provider and environment topology.
10. Data retention, deletion, and backup policy.

## 14. Key architecture constraints

- No agent can directly approve a procurement decision.
- No agent can perform external financial or purchasing actions in the MVP.
- No finding is marked compliant solely because a model says so.
- Numerical comparisons are calculated deterministically.
- Retrieval is always tenant/project scoped.
- Business API remains the authority for identity, permissions, and business-state transitions.
- A failed agent must not erase successful task outputs or the execution history.
