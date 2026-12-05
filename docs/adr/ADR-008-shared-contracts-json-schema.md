# ADR-008: Shared Contracts via JSON Schema

- **Status:** Accepted
- **Date:** 2026-12-05
- **Owner:** Forge Platform

## Context
The TypeScript Business API and Python AI Service exchange objectives, task plans, agent results, evidence references, and verification outcomes. Schema drift between languages is a major reliability risk.

## Decision
Maintain canonical **JSON Schema (Draft 2020-12)** files in `packages/contracts/schemas/` with explicit `schemaVersion`.
- TypeScript validates cross-service payloads using **Ajv** (`ajv` + `ajv-formats`) against these schemas alongside Zod for HTTP DTOs.
- Python validates payloads using **Pydantic v2** models plus contract tests verifying alignment with `packages/contracts/schemas/`.

## Alternatives Considered
- **OpenAPI codegen only:** Harder to share internal LangGraph/agent contracts cleanly.

## Consequences
- Single language-neutral source of truth for agent and orchestration contracts.
- Cross-language contract tests catch drift immediately in CI.
