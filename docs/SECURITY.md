# Forge Security Architecture

## Tenant Isolation
Every tenant-owned collection in MongoDB stores `organizationId` (and `projectId` where applicable). All repository/service queries filter by `req.principal.organizationId` resolved from active `memberships` in MongoDB—never trusting client-supplied organization IDs.

## Service-to-Service Security
Internal FastAPI endpoints (`/internal/v1/*`) require `x-internal-token` validated with constant-time `hmac.compare_digest` against `INTERNAL_SERVICE_SECRET`. They are not exposed through the public Business API.

## Document & AI Security
- Private S3 buckets with short-lived presigned URLs (300s upload, 120s download).
- Filename sanitization, extension allowlist, MIME allowlist, size limits, and binary magic-byte verification (`file-type`).
- Prompt-injection screening (`sanitize_untrusted_document_text`) treats all document content as untrusted data.
- Agents have no tool permissions to approve awards, create POs, or mutate business state directly.
- Pino logger redacts `authorization`, `x-internal-token`, passwords, tokens, and API keys.
