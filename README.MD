# Forge — Autonomous Project Intelligence Platform for Construction Procurement

## 1. What Forge Is
Forge is an autonomous, evidence-driven project intelligence platform for construction procurement. Users submit natural-language objectives (for example, evaluating 480V switchgear supplier bids against project specifications), and Forge coordinates bounded specialist agents, deterministic commercial/technical calculators, and evidence verification to produce an auditable recommendation for human review.

## 2. The Problem It Solves
Construction procurement teams reconcile fragmented specifications, supplier bids, datasheets, schedules, and commercial exclusions. Manual leveling is slow, error-prone, and difficult to audit. Forge automates extraction, deterministic bid leveling, specification compliance checking, and risk identification while keeping all consequential decisions under human control.

## 3. Core Features
- **Multi-Tenant Organization & Project Isolation:** Strict `organizationId` and `projectId` scoping across MongoDB, S3, retrieval, and AI execution.
- **Role-Based Access Control (RBAC):** `ORG_ADMIN`, `PROJECT_MANAGER`, `PROCUREMENT_MANAGER`, `ENGINEER`, `APPROVER`, and `VIEWER`.
- **Private Versioned Document Lifecycle:** Short-lived S3 presigned URLs, SHA-256 checksums, binary file-signature validation (`file-type`), and immutable `documentVersions`.
- **LangGraph Orchestration:** Bounded, dependency-aware task planning, parallel wave execution, failure isolation, and checkpointed resume support.
- **6 Specialist Agents:** Document Intelligence, Bid Analysis (deterministic `Decimal` math), Specification Compliance (deterministic unit normalization), Vendor Intelligence, Delivery Risk, and Product Discovery.
- **Evidence Verification & Synthesis:** Every material finding links to canonical `documentId` + `documentVersionId` + page/section/excerpt; positive claims without evidence are rejected or flagged for human review.
- **Human Review & Immutable PDF Reports:** Explicit `approvals` workflow and `pdfkit`-generated versioned PDF reports.

## 4. High-Level Architecture
`Client -> TypeScript Business API (Express 5) -> MongoDB Atlas + Private AWS S3 + Python AI Service (FastAPI + LangGraph)`

- **AI proposes and analyzes.**
- **Business API validates and controls.**
- **Humans approve consequential decisions.**

## 5. Technology Stack
| Layer | Technology |
|---|---|
| Business API | TypeScript (strict), Node.js 22, Express 5, Zod, Ajv, Pino, PDFKit |
| AI Service | Python 3.11+, FastAPI, LangGraph, Pydantic v2, pypdf, python-docx, openpyxl |
| Database | MongoDB (Mongoose-free native driver with explicit compound indexes) |
| Object Storage | AWS S3 (SeaweedFS in local Docker Compose; `InMemoryStorageProvider` in tests) |
| Contracts | JSON Schema (Draft 2020-12) in `packages/contracts/schemas/` |

## 6. Repository Structure
```text
forge/
├── apps/
│   ├── api/                 # TypeScript Business API
│   └── ai/                  # Python FastAPI + LangGraph AI Service
├── packages/
│   └── contracts/           # Canonical JSON Schemas & examples
├── docs/
│   ├── adr/                 # Architecture Decision Records (ADR-001..008)
│   ├── PRD.md, ARCHITECTURE.md, DATABASE.md, AGENT_SPECIFICATIONS.md, ...
├── docker-compose.yml       # Local MongoDB replica set + SeaweedFS S3
└── .env.example
```

## 7. Backend Responsibilities (`apps/api`)
Authentication (`argon2` + `jose` JWT), RBAC, organizations, memberships, projects, procurement packages, vendors, bids & line items (`Decimal.js`), S3 presigned upload/download authorization, objective lifecycle & durable `jobQueue` dispatch, findings, approvals, PDF report generation, and append-only `auditLogs`.

## 8. AI Service Responsibilities (`apps/ai`)
Internal service-authenticated FastAPI endpoints for document parsing, bounded LangGraph planning & execution, specialist agents, evidence verification, synthesis, token/cost budget enforcement, and checkpoint persistence.

## 9. Database Architecture & 10. Collections
MongoDB owns canonical business metadata across: `organizations`, `users`, `memberships`, `projects`, `procurementPackages`, `vendors`, `bids`, `bidLineItems`, `documents`, `documentVersions`, `extractedArtifacts`, `objectives`, `tasks`, `agentRuns`, `findings`, `evidenceReferences`, `approvals`, `reports`, `auditLogs`, and `jobQueue`. See [docs/DATABASE.md](docs/DATABASE.md).

## 11. Data Flow
1. Client uploads specification and bid PDFs via short-lived S3 presigned PUT URLs.
2. Business API verifies file signatures & SHA-256, then calls AI `/internal/v1/document-processing`.
3. Client submits an objective (`POST /v1/objectives`) with an `idempotencyKey`.
4. Business API loads strictly scoped project context and dispatches to AI `/internal/v1/objective-executions`.
5. LangGraph runs relevant agents, verifies evidence, and returns contract-validated results.
6. Objective transitions to `AWAITING_HUMAN_REVIEW` with a `PENDING` approval record.
7. Approver records decision (`POST /v1/approvals/:id/decision`) and exports a versioned PDF report.

## 12. Agent Architecture & 13. LangGraph Workflow
`validate_request -> interpret_objective -> create_plan -> execute_agents -> verify_evidence -> synthesize`
Agents communicate exclusively via validated `AgentResult` JSON Schema envelopes. See [docs/AGENTS.md](docs/AGENTS.md).

## 14. Document-Processing Lifecycle & 15. Evidence Verification
Uploaded files are never trusted by extension alone (`validateFileSignature`). Extracted text is treated as untrusted data with prompt-injection screening. The verifier (`apps/ai/app/verification/verifier.py`) checks that every cited `documentId`/`documentVersionId` belongs to the authorized project and flags ungrounded claims.

## 16. Authentication & Authorization
JWT Bearer tokens (`HS256`) are verified on every request, followed by a live MongoDB `memberships` lookup. Internal AI endpoints require `x-internal-token` matching `INTERNAL_SERVICE_SECRET`. See [docs/SECURITY.md](docs/SECURITY.md).

## 17. Environment Variables
See [.env.example](.env.example) for all configuration keys, defaults, and required values.

## 18. Local Setup & 19. Docker Setup
1. Copy `.env.example` to `.env`.
2. Start local MongoDB + S3: `docker compose up -d`.
3. Install & run Business API:
   ```bash
   cd apps/api && npm install && npm run dev
   ```
4. Install & run Python AI Service:
   ```bash
   cd apps/ai && python -m venv .venv && .venv/Scripts/activate && pip install -e ".[dev]"
   uvicorn app.main:app --reload --port 8000
   ```

## 20. Database Setup & 21. S3 Setup
- `apps/api/src/server.ts` runs `ensureDatabaseIndexes(db)` idempotently on startup.
- Local S3 uses SeaweedFS (`http://localhost:8333`); production uses private AWS S3 buckets with IAM least-privilege.

## 22. AI Provider Configuration
Set `LLM_PROVIDER=mock` for offline/deterministic tests, or `LLM_PROVIDER=openai-compatible` with `LLM_MODEL`, `LLM_API_KEY`, and `LLM_BASE_URL`. See [docs/adr/ADR-002-llm-provider-abstraction.md](docs/adr/ADR-002-llm-provider-abstraction.md).

## 23. Running Tests
- **TypeScript API (Vitest + MongoDB Memory Server):** `cd apps/api && npm test && npm run typecheck`
- **Python AI Service (Pytest):** `cd apps/ai && .venv/Scripts/python.exe -m pytest -v`

## 24. API Documentation & 25. Example API Requests
OpenAPI 3.1 manifest is served at `GET /v1/openapi.json`. See [docs/API.md](docs/API.md) for endpoint details and curl examples.

## 26. Deployment Guidance & 27. Cost Considerations
Designed for a ~USD 100 initial budget: single TypeScript API container + single Python AI container + MongoDB Atlas + private S3. Qdrant, Redis, and Kubernetes are intentionally deferred behind interfaces (see `docs/adr/`).

## 28. Known Limitations
- Scanned/image-only PDFs are flagged `OCR_REQUIRED` until an external OCR provider is enabled.
- `ProductDiscoveryAgent` does not query live external manufacturer catalogs in MVP.
- MongoDB `jobQueue` is suitable for MVP throughput; swap for SQS/BullMQ at higher scale.

## 29. Roadmap
1. Enable OCR provider for scanned engineering drawings.
2. Benchmark Qdrant hybrid retrieval against keyword retrieval on gold dataset.
3. Add Next.js web workspace (`apps/web`).

## 30. Troubleshooting
- **MongoDB replica set connection error:** Ensure `docker compose up -d` completed the `rs.initiate()` healthcheck.
- **401 on AI service:** Verify `INTERNAL_SERVICE_SECRET` matches in both `apps/api` and `apps/ai`.
