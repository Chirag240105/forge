# Forge — Implementation Plan

**Version:** 1.0  
**Planning style:** Milestone-based, vertical-slice delivery  
**Constraint:** Initial budget approximately USD 100; avoid unnecessary infrastructure

---

## 1. Delivery strategy

Build one complete procurement workflow end to end before broadening the product. The first demonstrable workflow is:

**Create project → create switchgear package → upload specification and supplier bids → submit objective → generate plan → compare bids and check compliance → verify evidence → human review → export report.**

Do not start by building six sophisticated agents, a large dashboard, or a complex microservice platform independently. Establish contracts, persistence, security, and an evaluation set early.

## 2. Proposed monorepo

```text
forge/
  apps/
    web/                  # Next.js + TypeScript (proposed)
    api/                  # Node.js + TypeScript business API (proposed)
    ai/                   # FastAPI + Python
  packages/
    contracts/            # JSON Schema source of truth
    config/
  infrastructure/
    docker/
    aws/
    monitoring/
  docs/
    PRD.md
    ARCHITECTURE.md
    DATABASE.md
    AGENT_SPECIFICATIONS.md
    IMPLEMENTATION_PLAN.md
    DECISIONS.md
  tests/
    fixtures/
    evaluation/
    integration/
  docker-compose.yml
  README.md
```

## 3. Milestones

### M0 — Decisions and project foundation
Deliverables:
- Confirm frontend and backend frameworks.
- Confirm Qdrant or defer vector database until justified.
- Choose LLM provider/model based on a small evaluation.
- Choose document extraction/OCR approach.
- Choose queue and LangGraph checkpoint persistence.
- Choose auth/session approach.
- Create ADRs and environment templates.
- Initialize monorepo, linting, formatting, tests, CI, Docker Compose.

Exit criteria:
- Every unresolved architecture choice has an owner, decision, rationale, and date.
- Local development starts from documented commands.
- No secrets are committed.

### M1 — Identity, tenancy, and project domain
Deliverables:
- Organization, user, membership, project collections.
- Authentication and session handling.
- Role and project-level permission checks.
- Procurement package CRUD.
- Audit event foundation.
- API error format and request correlation IDs.

Exit criteria:
- Cross-organization access tests pass.
- Unauthorized roles cannot access protected routes.
- All tenant-owned queries include tenant scope.

### M2 — Document upload and processing
Deliverables:
- Private S3 bucket and upload authorization.
- Document/document-version metadata.
- File validation, size limits, checksum, malware scan integration.
- PDF/DOCX/XLSX/CSV extraction pipeline.
- OCR path for scanned documents.
- Extraction status and retry UI/API.
- Page/table/source-span preservation.

Exit criteria:
- A user can upload, view processing status, and inspect extracted text/tables.
- Failed processing is visible and safely retryable.
- Original versions remain immutable.

### M3 — Retrieval and evidence foundation
Deliverables:
- Chunking strategy and metadata.
- Hybrid retrieval baseline: keyword + semantic where available.
- Tenant/project filters and authorization re-check.
- Evidence-reference schema.
- Source viewer with page/section references.
- Retrieval evaluation set.

Exit criteria:
- Known test questions retrieve expected source passages.
- Every returned chunk carries document/version/source metadata.
- Tenant isolation tests cover retrieval.

### M4 — Shared contracts and first agents
Deliverables:
- JSON Schema contracts with versioning.
- TypeScript and Python validation.
- Document Intelligence Agent.
- Bid Analysis Agent.
- Deterministic money/unit calculation utilities.
- Agent run persistence and telemetry.

Exit criteria:
- Invalid agent outputs are rejected.
- Commercial totals match reference calculations.
- Findings preserve evidence references and unknowns.

### M5 — Specification compliance and verification
Deliverables:
- Requirement extraction/normalization.
- Specification Compliance Agent.
- Unit normalization library and tests.
- Evidence verification stage.
- Contradiction and missing-information handling.
- Human-engineer review flags.

Exit criteria:
- Requirement-by-requirement output is reviewable.
- Missing offer data is not mislabeled as compliant.
- Unsupported claims are caught by evaluation tests.

### M6 — Durable orchestration
Deliverables:
- LangGraph objective workflow.
- Bounded planner and task graph validation.
- Queue dispatch and worker.
- Parallel task execution with concurrency limits.
- Checkpoint persistence, retries, interrupts, and resume.
- Idempotency and outbox/durable dispatch strategy.
- Execution status API and progress UI.

Exit criteria:
- Objective returns persistent ID immediately.
- Independent tasks can run concurrently.
- Simulated interruption resumes without duplicate side effects.
- Budget and task limits are enforced.

### M7 — Review, reporting, and complete UX
Deliverables:
- Objective, Execution, and Results views.
- Evidence panel and bid comparison.
- Approval queue and decision records.
- Report generation and PDF export.
- Audit history and execution detail.
- Delivery Risk and Vendor Intelligence agents as needed for the workflow.

Exit criteria:
- A user can complete the flagship workflow without developer intervention.
- Recommendation, approval, and execution are clearly distinct.
- Report includes evidence, assumptions, limitations, and methodology.

### M8 — Evaluation, hardening, and release
Deliverables:
- Gold evaluation dataset and regression suite.
- Security review and tenant-isolation tests.
- Prompt-injection and malicious-file tests.
- Load/cost tests.
- Monitoring, alerts, backups, retention, and deletion policy.
- Deployment runbook and incident procedures.
- Product demo dataset and onboarding.

Exit criteria:
- Critical security tests pass.
- Quality metrics are measured and documented.
- Per-objective cost is visible and bounded.
- Recovery and backup procedures are tested.

## 4. Critical path

```text
Foundation
   ↓
Identity + tenancy
   ↓
Document ingestion
   ↓
Contracts + evidence model
   ↓
Bid analysis + specification compliance
   ↓
Verification
   ↓
Durable orchestration
   ↓
Review + report
   ↓
Evaluation + hardening
```

Vendor Intelligence and Product Discovery should not block the first end-to-end release if the initial package can be evaluated using project documents and submitted bids.

## 5. Suggested first sprint breakdown

### Sprint 1: Foundations
- Repository and workspace setup.
- Shared environment/config strategy.
- MongoDB connection and health checks.
- Organization/user/membership models.
- Auth and tenant-scoped middleware.
- Project and package APIs.
- Basic tests and CI.

### Sprint 2: Document pipeline
- S3 integration and presigned uploads.
- Document/version metadata.
- File validation and checksum.
- Extraction worker skeleton.
- Processing status endpoints.
- Sample procurement document fixtures.

### Sprint 3: Evidence and retrieval
- Extraction schema and source locations.
- Chunk storage and retrieval interface.
- Hybrid retrieval baseline.
- Evidence viewer API.
- Retrieval test harness.

### Sprint 4: Bid analysis
- Bid and bid-line-item schema.
- Normalization pipeline.
- Deterministic commercial calculations.
- Bid Analysis Agent.
- Comparison report payload.

### Sprint 5: Compliance and verification
- Requirement schema.
- Specification Compliance Agent.
- Unit conversion tests.
- Evidence verification.
- Conflict and unknown handling.

### Sprint 6: Orchestration and review
- Objective lifecycle.
- LangGraph state graph.
- Queue/checkpoint integration.
- Task persistence and resume.
- Review/approval and PDF report.

Sprint duration should be determined by actual availability and learning curve; this plan does not assume a fixed calendar.

## 6. Engineering standards

- TypeScript strict mode and Python type checking.
- Linting, formatting, and pre-commit checks.
- Unit tests for deterministic logic.
- Contract tests across TypeScript/Python.
- Integration tests for API, database, storage, and queue.
- Evaluation tests for extraction, retrieval, and agent quality.
- Structured logs and correlation IDs.
- No secrets in code or logs.
- Database migrations/index creation documented and repeatable.
- Pull requests should include tests and a concise risk note.
- Every significant architectural choice gets an ADR.

## 7. Testing strategy

| Layer | What to test |
|---|---|
| Unit | Calculations, normalization, state transitions, validators |
| Contract | JSON Schema compatibility across TS and Python |
| Integration | MongoDB, S3, queue, checkpoint, Qdrant |
| Security | RBAC, tenant isolation, signed URL scope, prompt injection |
| Evaluation | Extraction, retrieval, compliance, evidence, hallucination |
| Resilience | Duplicate messages, retries, worker crash, resume |
| UX | Upload, objective creation, progress, review, report |

Use synthetic or appropriately licensed test documents. Do not place real confidential bid submissions in public repositories or third-party model test prompts without authorization.

## 8. Budget and cost controls

Initial budget is approximately USD 100. Treat this as a hard experiment budget, not a production operating budget.

- Prefer managed/free development tiers only after checking current limits and billing behavior.
- Use local Docker for development where practical.
- Avoid Kubernetes, dedicated agent services, and unnecessary observability vendors.
- Add per-objective and per-agent token/cost ceilings.
- Cache document extraction and embeddings by content hash and version.
- Limit context size and retrieve only relevant passages.
- Use deterministic code instead of model calls for arithmetic and validation.
- Keep a manual cost ledger for model, storage, database, vector, hosting, and egress costs.
- Add budget alerts and hard application-level spend limits where provider APIs support them.
- Never assume a free tier or pricing is permanent.

## 9. Definition of done

A feature is done only when:
- Its acceptance criteria are met.
- Authorization and tenant scope are tested.
- Inputs and outputs are validated.
- Failure behavior is defined.
- Logs and operational signals exist where needed.
- Documentation is updated.
- Tests run in CI.
- No unresolved critical security issue remains.

## 10. Risks to schedule

- Unclear document formats and poor scans.
- Unsettled provider decisions.
- LLM output variability.
- Cross-language schema drift.
- Queue/checkpoint complexity.
- Insufficient real-world evaluation data.
- Scope creep into external integrations or full vendor intelligence.

Mitigate by making decisions early, using representative documents, keeping contracts central, and prioritizing one complete workflow.
