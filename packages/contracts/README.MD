# Forge Shared Contracts

Canonical JSON Schema (Draft 2020-12) definitions shared between the TypeScript Business API (`apps/api`) and the Python AI Service (`apps/ai`).

## Contract Families

- `evidence-reference.v1.json`: Source-traceable evidence reference linking a finding to a canonical MongoDB `documentId` and `documentVersionId`.
- `finding.v1.json`: Structured conclusion emitted by a specialist agent or synthesis stage.
- `agent-result.v1.json`: Standard output envelope for all 6 specialist agents.
- `execution-plan.v1.json`: Bounded, dependency-aware task graph produced by the planner.
- `objective-execution-request.v1.json`: Scoped, authorized payload sent from the Business API to the AI Service.

## Rules

1. Every contract carries `schemaVersion` (`"1.0"`).
2. `additionalProperties: false` is enforced on core envelopes to catch schema drift early.
3. Both TypeScript (Ajv) and Python (Pydantic + `jsonschema`) validate against these files in automated tests.
