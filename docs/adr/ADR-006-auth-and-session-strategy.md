# ADR-006: Authentication and Session Strategy

- **Status:** Accepted for MVP
- **Date:** 2026-12-05
- **Owner:** Forge Security

## Context
Forge needs secure authentication for users across organizations, role-based access control (RBAC), and authenticated internal service-to-service communication between the TypeScript Business API and Python AI Service.

## Decision
- **User Auth:** Password hashing with **Argon2id** (`argon2`) and short-lived **JWT access tokens** (`jose`, HS256 in dev / configurable secret/key in prod). Organization context is resolved per request from `memberships` in MongoDB, never trusted blindly from token claims alone.
- **Service-to-Service Auth:** Signed internal HMAC/Bearer service token (`INTERNAL_SERVICE_SECRET`) plus `X-Correlation-Id` and validated `organizationId`/`projectId` context headers/payloads.

## Alternatives Considered
- **External IdP (Cognito/Auth0) from day one:** Adds setup/cost friction for local tests; the `AuthService` interface allows swapping to OIDC/Cognito later.

## Consequences
- Fully self-contained local development and automated testing.
- Every request still verifies active `membership` status and role in MongoDB.
