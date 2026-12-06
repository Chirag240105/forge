# Forge API Contracts

All API boundaries between `apps/web`, `apps/api`, `apps/ai`, and `apps/mcp` are governed by Draft 2020-12 JSON Schemas in `packages/contracts/`.

## 1. Contract Validation
- **TypeScript (`apps/api`)**: Validated via `Ajv` (`apps/api/src/contracts/`).
- **Python (`apps/ai`)**: Validated via `Pydantic v2` (`apps/ai/app/schemas/`).

## 2. Public Business API (`apps/api` — `/v1/*`)
- **Auth**: `POST /v1/auth/register`, `POST /v1/auth/login`, `POST /v1/auth/refresh`, `POST /v1/auth/logout`
- **Projects**: `GET /v1/projects`, `POST /v1/projects`, `GET /v1/projects/:id`, `PATCH /v1/projects/:id`
- **Packages**: `GET /v1/projects/:id/packages`, `POST /v1/projects/:id/packages`, `GET /v1/packages/:id`
- **Vendors & Bids**: `GET /v1/vendors`, `POST /v1/vendors`, `GET /v1/packages/:id/bids`, `POST /v1/packages/:id/bids`
- **Documents (S3 Presigned)**: `POST /v1/projects/:id/documents/upload-url`, `POST /v1/documents/:id/confirm`, `GET /v1/documents/:id/download-url`, `DELETE /v1/documents/:id`
- **Intake**: `POST /v1/intake/parse` (natural language & voice-transcript parsing)
- **Objectives & Orchestration**: `POST /v1/objectives`, `POST /v1/objectives/:id/execute`, `GET /v1/objectives/:id`
- **Approvals & Reports**: `GET /v1/approvals`, `POST /v1/approvals/:id/decision`, `GET /v1/objectives/:id/report.pdf`

## 3. Internal AI Service API (`apps/ai` — `/internal/v1/*`)
Protected by `x-internal-token` matching `INTERNAL_SERVICE_TOKEN`:
- `POST /internal/v1/objective-executions` — Executes the LangGraph Conductor (`StateGraph`)
- `POST /internal/v1/document-processing` — Classifies and extracts structured fields from uploaded documents
- `GET /internal/v1/health` — Service health & LLM provider status
