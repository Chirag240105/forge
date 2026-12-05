# Forge Business API Reference

Base URL: `/v1` | Health: `GET /health` | OpenAPI: `GET /v1/openapi.json`

## Authentication
- `POST /v1/auth/register` — Create organization, admin user, and `ORG_ADMIN` membership.
- `POST /v1/auth/login` — Authenticate with email/password and receive JWT.
- `GET /v1/auth/me` — Return authenticated principal and active role.

## Organizations & Memberships
- `GET /v1/organizations/current` — Get current organization.
- `PATCH /v1/organizations/current` — Update organization settings (`ORG_ADMIN`).
- `GET /v1/memberships` — List organization memberships.
- `POST /v1/memberships` — Add member with role and optional `projectIds`.
- `PATCH /v1/memberships/:membershipId` — Update role, status, or project scope.

## Projects & Procurement
- `POST /v1/projects` / `GET /v1/projects` / `GET /v1/projects/:projectId` / `PATCH /v1/projects/:projectId` / `POST /v1/projects/:projectId/archive`
- `POST /v1/projects/:projectId/packages` / `GET /v1/projects/:projectId/packages` / `GET /v1/packages/:packageId` / `PATCH /v1/packages/:packageId`

## Vendors & Bids
- `POST /v1/vendors` / `GET /v1/vendors` / `GET /v1/vendors/:vendorId` / `PATCH /v1/vendors/:vendorId`
- `POST /v1/packages/:packageId/bids` / `GET /v1/packages/:packageId/bids` / `GET /v1/bids/:bidId`

## Documents
- `POST /v1/projects/:projectId/documents/upload-url` — Issue short-lived S3 presigned PUT URL.
- `POST /v1/documents/:documentId/complete-upload` — Verify file signature & SHA-256, trigger AI extraction.
- `GET /v1/projects/:projectId/documents` / `GET /v1/documents/:documentId` / `GET /v1/documents/:documentId/versions` / `GET /v1/documents/:documentId/download-url`

## Objectives, Findings, Approvals & Reports
- `POST /v1/objectives` — Create durable objective (202 Accepted, supports `idempotencyKey`).
- `POST /v1/objectives/:objectiveId/execute` — Run LangGraph workflow and persist findings/approval.
- `GET /v1/objectives/:objectiveId/execution` — Inspect tasks and agent runs.
- `GET /v1/objectives/:objectiveId/findings` & `GET /v1/objectives/:objectiveId/evidence`
- `GET /v1/approvals` & `POST /v1/approvals/:approvalId/decision`
- `POST /v1/objectives/:objectiveId/reports` & `GET /v1/reports/:reportId/pdf`
- `GET /v1/audit-logs`
