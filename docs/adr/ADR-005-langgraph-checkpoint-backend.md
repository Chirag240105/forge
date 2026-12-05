# ADR-005: LangGraph Checkpoint Backend

- **Status:** Accepted for MVP
- **Date:** 2026-12-05
- **Owner:** Forge AI Engineering

## Context
LangGraph workflows must persist graph state across steps, support human-review interrupts, and resume after process crashes without re-running completed specialist agents.

## Decision
Implement a **MongoDB-backed checkpoint repository** (`langgraphCheckpoints` collection) behind a `CheckpointStore` interface in `apps/ai/app/persistence/`, alongside an in-memory implementation for fast unit tests.

## Alternatives Considered
- **Postgres (`langgraph-checkpoint-postgres`):** Introduces a second database engine just for checkpoints.
- **SQLite:** Not durable across ephemeral container restarts in cloud deployments.

## Consequences
- Uses the existing MongoDB Atlas cluster; no additional database cost.
- Checkpoints are scoped by `organizationId`, `projectId`, and `executionId` (thread_id).
