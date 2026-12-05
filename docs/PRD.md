# Forge — Product Requirements Document

**Version:** 1.0  
**Status:** Working baseline for implementation  
**Product:** Forge — Autonomous Project Intelligence for Construction Procurement  
**Deployment posture:** Cloud-first  
**Autonomy posture:** Recommendation-first; humans approve consequential actions

---

## 1. Executive summary

Forge is an autonomous project intelligence platform for construction procurement. A user submits a plain-English objective—for example, “Evaluate the switchgear bids for the North Campus data-center project and recommend the strongest compliant option.” Forge interprets the objective, gathers authorized project context, creates a bounded execution plan, coordinates specialist agents, verifies findings against source evidence, and returns an auditable recommendation for human review.

Forge is not intended to be a generic chat interface. It is a system for completing defined bodies of procurement analysis work. It maintains project context, task dependencies, agent execution history, source references, decisions, approvals, and generated reports.

**Product principle:** autonomous in analysis; evidence-driven in reasoning; transparent in execution; human-controlled in consequential decisions.

## 2. Problem statement

Construction procurement decisions often require teams to reconcile large, fragmented information sets: bid documents, bills of quantities, technical specifications, vendor submissions, schedules, datasheets, clarifications, and project constraints. The work is repetitive but consequential. Manual comparison can be slow, difficult to audit, and vulnerable to overlooked exclusions, inconsistent units, missing evidence, or schedule assumptions.

Forge aims to reduce the coordination and analysis burden without pretending that uncertain or incomplete information is certain. It should make it easier to answer:
- What did each supplier offer?
- Does each offer satisfy the project's technical requirements?
- What is included, excluded, ambiguous, or missing?
- What are the commercial and delivery implications?
- Which findings are supported by which document and page?
- What needs an engineer, procurement manager, or approver to decide?

## 3. Product vision and mission

**Vision:** Transform how construction organizations manage complex procurement by introducing an autonomous intelligence layer that understands project context, coordinates specialist expertise, and delivers verifiable outcomes.

**Mission:** Move project teams from manual procurement coordination to intelligent, evidence-backed execution.

## 4. Target market and initial use cases

Forge will support a shared procurement workflow for:

1. **Data-center construction:** switchgear, transformers, generators, UPS, cooling/HVAC, power distribution, fire protection, and other critical equipment packages.
2. **General construction:** building materials, mechanical/electrical packages, supplier bid comparison, technical specifications, vendor qualification, and procurement schedules.

The first flagship workflow should be **switchgear bid evaluation for a data-center project**. This is a focused proving ground with meaningful technical, commercial, and delivery dimensions. The platform should be configurable enough to support general construction packages without creating separate products or codebases.

## 5. Users and personas

| Persona | Primary needs |
|---|---|
| Organization Admin | Manage organization, members, roles, security, and settings |
| Project Manager | Create projects, set objectives, track execution and decisions |
| Procurement Manager | Manage packages, vendors, bids, commercial comparisons, and recommendations |
| Procurement / Site Engineer | Review technical requirements, compliance, exceptions, and evidence |
| Approver / Finance | Review recommendations, budget impact, and approval requests |

## 6. Product goals

### Goals
- Turn natural-language procurement objectives into explicit, reviewable plans.
- Use project and package context rather than treating each prompt as isolated.
- Delegate work to specialist agents with strict input/output contracts.
- Ground material findings in document-level evidence.
- Make uncertainty, conflicts, omissions, and assumptions visible.
- Persist execution state so long-running work can be resumed and audited.
- Keep consequential decisions under human control.
- Measure quality, latency, and cost per objective.

### Non-goals for the initial release
- Autonomous purchase-order submission or supplier award.
- Payments, contract signing, or financial commitments.
- ERP/procurement-suite integrations.
- Private/offline enterprise deployment.
- Real-world site surveillance.
- Fully automated vendor onboarding or credit scoring.
- Replacing licensed engineering, legal, or financial judgment.

## 7. MVP scope and prioritization

### P0 — Required for a complete first workflow
- Organization and user management.
- Secure authentication and role-based access control.
- Projects and procurement packages.
- Private document upload, versioning, and processing status.
- Natural-language objective creation.
- Objective interpretation and task planning.
- Specialist-agent execution through an orchestrator.
- Evidence-backed findings and source references.
- Verification, contradiction detection, and uncertainty handling.
- Persistent execution history and recovery.
- Human review and approval workflow.
- Exportable procurement evaluation report.
- Audit events for important actions.

### P1 — After the core workflow is reliable
- Expanded vendor intelligence.
- Product/equipment alternatives discovery.
- Advanced project and procurement analytics.
- More document types and richer drawing/table extraction.

### P2 — Later integrations
- ERP and procurement-system integrations.
- Supplier portals and structured vendor submission workflows.
- Enterprise policy integrations and advanced deployment options.

## 8. Core user journey

1. A user creates or opens a project.
2. The user creates a procurement package (for example, “11 kV switchgear”).
3. The user uploads project specifications, bid submissions, datasheets, schedules, and relevant clarifications.
4. Forge validates and processes the files, preserving document versions and source locations.
5. The user submits an objective in plain English and may specify constraints such as budget, required date, evaluation criteria, or preferred output.
6. Forge interprets the request. If critical information is missing, it asks for clarification rather than silently inventing it.
7. Forge retrieves authorized project context and creates a task graph with dependencies and acceptance criteria.
8. Specialist agents execute independent tasks in parallel where safe; dependent tasks run after prerequisites.
9. A verification layer checks calculations, evidence references, conflicts, and unsupported claims.
10. Forge synthesizes a recommendation with assumptions, risks, and unresolved questions.
11. An authorized human reviews, requests changes, approves, or rejects the recommendation.
12. Forge stores the final report and execution history.

## 9. Objective lifecycle

Suggested states:

`DRAFT` → `SUBMITTED` → `INTERPRETING` → (`AWAITING_CLARIFICATION`) → `PLANNING` → (`AWAITING_PLAN_APPROVAL`) → `EXECUTING` → `VERIFYING` → `AWAITING_HUMAN_REVIEW` → `COMPLETED`

Exceptional states: `PAUSED`, `NEEDS_ATTENTION`, `FAILED`, `CANCELLED`.

Transitions must be explicit and validated. A completed analysis is not equivalent to an approved procurement decision. The UI and API must distinguish:
- Recommendation generated
- Approval requested
- Approved / rejected
- External action completed (not in MVP)

## 10. Functional requirements

### 10.1 Identity and tenancy
- Users belong to organizations through memberships.
- Every tenant-owned record is scoped to an `organizationId`.
- Project-level records are additionally scoped to a `projectId` where applicable.
- Authorization is checked at every API and data-access boundary.
- Roles are enforced server-side; hiding a UI control is not authorization.

### 10.2 Projects and procurement packages
- Create, update, archive, and view projects.
- Create procurement packages within projects.
- Store package type, scope, evaluation criteria, key dates, and status.
- Support configurable package types rather than hard-coding only data-center equipment.

### 10.3 Document management
- Upload files to private object storage using short-lived, scoped upload authorization.
- Record metadata, checksum, version, uploader, project, package, processing status, and timestamps.
- Preserve original files and prior versions.
- Extract text, tables, and relevant metadata.
- Maintain page, section, table, and source-span references wherever possible.
- Support PDF, DOCX, XLSX, and CSV initially; OCR for scanned PDFs is a required capability of the ingestion pipeline, though provider choice remains open.
- Reject unsupported, oversized, malformed, or suspicious files.

### 10.4 Objective workspace
- Accept a natural-language objective and optional structured constraints.
- Display interpreted intent, assumptions, missing information, and acceptance criteria.
- Allow clarification before execution.
- Show the execution plan and task dependencies.
- Show status, progress, warnings, and agent activity.
- Present results separately from conversation-style interaction.

### 10.5 Agent execution
- Invoke only agents relevant to the objective.
- Validate agent inputs and outputs against shared schemas.
- Enforce bounded retries, timeouts, token/cost budgets, and tool permissions.
- Persist task and run states.
- Allow safe resume after interruption.
- Prevent duplicate side effects through idempotency keys.

### 10.6 Evidence and verification
- Each material finding must link to one or more source references, or explicitly state that it is an inference/assumption with no direct source.
- A source reference should include document ID/version and page/section/table/span where available.
- Validate that referenced sources exist and are accessible to the requesting user.
- Detect conflicting values and contradictory statements.
- Do not convert missing evidence into a positive compliance claim.
- Use deterministic code for arithmetic, unit conversion, totals, and scoring wherever practical.

### 10.7 Human review and approvals
- Provide a review queue for recommendations.
- Record reviewer, decision, comments, timestamp, and relevant report version.
- Require explicit approval for supplier award, purchase orders, financial commitments, and consequential project-record changes.
- Do not describe an unapproved recommendation as an executed transaction.

### 10.8 Reporting
- Generate a structured report with executive summary, evaluation methodology, comparison tables, technical compliance, commercial analysis, delivery risks, assumptions, exceptions, and recommendation.
- Include evidence references and unresolved questions.
- Preserve report version and the execution that produced it.
- Export PDF in the MVP.

## 11. User experience requirements

Forge Workspace should be organized around three views:

- **Objective:** request, constraints, interpretation, assumptions, and success criteria.
- **Execution:** plan, task graph, agent status, dependencies, logs, warnings, and recovery state.
- **Results:** comparison, findings, evidence, risks, recommendation, and approvals.

The product should not resemble a generic chat wrapper. Conversation may be one input method, but the durable work object is the objective and its execution record.

## 12. Non-functional requirements

Initial targets to validate during implementation:
- 99.5% monthly availability target for the MVP service (a goal, not a guarantee).
- Interactive APIs should return quickly; long-running analysis must execute asynchronously.
- Every objective should have traceable task/run history.
- Execution should recover without duplicating consequential actions.
- Tenant isolation must be enforced across database, object storage, retrieval, and agent tools.
- Secrets must not be committed to source control or exposed to clients.
- Cost and token usage should be measurable per objective and agent.
- System behavior should be observable through structured logs, metrics, and traces.
- Components should remain modular without premature microservice proliferation.

## 13. Success metrics and evaluation

Measure quality before optimizing for the number of agents or features.

| Area | Example metric |
|---|---|
| Document extraction | Field-level accuracy on a reviewed test set |
| Retrieval | Recall@k for known relevant evidence |
| Evidence | Citation/source-span correctness |
| Commercial analysis | Arithmetic and total-price accuracy |
| Technical review | Compliance classification accuracy against expert labels |
| Orchestration | Task completion, retry, and recovery rates |
| Human review | Escalation rate and reviewer correction rate |
| Performance | End-to-end latency by objective type |
| Economics | Cost per objective and per agent |
| Safety | Unauthorized access tests and unsupported-claim rate |

Create a small, manually reviewed benchmark set of realistic procurement packages before claiming production-grade accuracy.

## 14. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Incorrect document extraction | Preserve source, validate important fields, expose uncertainty |
| Hallucinated findings | Evidence-required contracts and verification |
| Conflicting bid/spec values | Surface conflicts; do not silently choose one |
| LLM arithmetic errors | Deterministic calculations and unit normalization |
| High inference cost | Route only necessary agents; budgets, caching, model evaluation |
| Long-running failures | Durable state, checkpoints, retries, idempotency |
| Cross-tenant leakage | Authorization at every boundary; isolation tests |
| Prompt injection in documents | Treat retrieved content as untrusted data; tool allowlists |
| Scope expansion | Deliver one end-to-end switchgear workflow first |
| Weak differentiation | Focus on reliable execution, evidence, and auditability |

## 15. MVP acceptance criteria

The MVP is acceptable when a test organization can:
1. Create a project and procurement package.
2. Upload private, versioned documents.
3. Submit a natural-language objective and receive a persistent objective ID.
4. See Forge interpret the request and create a task graph.
5. Execute relevant specialist agents with validated contracts.
6. Compare at least two bids across commercial and technical dimensions.
7. See evidence references for material findings.
8. See missing information, conflicts, and uncertainty clearly.
9. Resume a deliberately interrupted execution without duplicate task side effects.
10. Review and approve/reject a recommendation.
11. Export a report containing methodology, evidence, assumptions, and limitations.
12. Prove that one organization cannot access another organization's records, files, or vectors.

## 16. Product decisions and open questions

### Confirmed baseline
- Product: Forge.
- Initial market: general construction procurement and data-center construction.
- Cloud-first deployment.
- Recommendation-first autonomy with human approval for consequential actions.
- TypeScript for the business backend.
- Python + FastAPI for AI services.
- MongoDB Atlas for application data.
- AWS S3 for files and artifacts.
- LangGraph for orchestration.
- Qdrant is the proposed vector store and should be treated as a pending confirmation until explicitly approved.

### Provisional technical assumptions
- Next.js + TypeScript frontend.
- Node.js + Express business API.
- Python + FastAPI AI service.
- Shared JSON Schema contracts, with Zod and Pydantic validation.
- Docker for local development and deployment packaging.

### Decisions still required before production implementation
- Confirm frontend and TypeScript API frameworks.
- Confirm Qdrant.
- Select LLM provider/model after testing quality, structured output, latency, and cost.
- Select OCR/document extraction approach.
- Select durable queue and LangGraph checkpoint persistence.
- Select authentication/session strategy.
- Confirm exact budget and acceptable monthly operating cost.
- Finalize role/permission matrix and retention policy.

## 17. Release strategy

Build one complete, measurable workflow rather than a broad collection of disconnected agents. The recommended first vertical slice is:

**Project → switchgear package → document ingestion → objective → plan → bid and specification analysis → evidence verification → human review → PDF report.**

Only expand to more package types after this workflow is reliable on a representative evaluation set.
