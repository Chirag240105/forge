# ADR-001: TypeScript Business API Framework

- **Status:** Accepted (Provisional baseline confirmed for MVP)
- **Date:** 2026-12-05
- **Owner:** Forge Architecture

## Context
Forge requires a TypeScript business API responsible for authentication, RBAC, tenant isolation, project/procurement CRUD, S3 presigned URLs, objective lifecycle management, approvals, and audit logging.

## Decision
Use **Node.js 22 + Express 5** with TypeScript strict mode, Zod request validation, Pino structured logging, Helmet, CORS, and `express-rate-limit`.

## Alternatives Considered
- **Fastify:** Higher raw throughput and built-in JSON Schema validation, but Express 5 has native async error handling, minimal boilerplate, and broad ecosystem familiarity.
- **NestJS:** Strong structure for large teams, but introduces decorator/DI overhead and heavier abstractions than needed for a focused MVP.

## Consequences
- Simple, explicit `route -> middleware -> controller -> service -> repository` layering.
- Easy to swap or wrap if a future service needs higher throughput.
- Requires explicit Zod validation middleware on all routes since Express does not validate bodies natively.
