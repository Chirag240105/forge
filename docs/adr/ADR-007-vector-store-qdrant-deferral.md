# ADR-007: Vector Store (Qdrant) Deferral and Retrieval Interface

- **Status:** Proposed (Qdrant deferred for MVP)
- **Date:** 2026-12-05
- **Owner:** Forge AI Engineering

## Context
`DECISIONS.md` lists Qdrant as proposed, not confirmed. Adding a managed Qdrant cluster increases monthly cost and operational complexity before retrieval quality has been benchmarked on procurement documents.

## Decision
Define a `RetrievalBackend` interface in `apps/ai/app/retrieval/interfaces.py` that strictly enforces `organization_id` and `project_id` filters. Implement:
1. A **Scoped Keyword/BM25-style MongoDB/In-Memory Retriever** for the MVP vertical slice.
2. A **Qdrant Adapter stub/interface** ready to be enabled once retrieval evaluation justifies Qdrant hosting.

## Alternatives Considered
- **Mandatory Qdrant in docker-compose and production:** Increases memory/cost footprint before proving semantic search is needed over structured section/table retrieval.

## Consequences
- Keeps MVP infrastructure within the ~USD 100 budget.
- Retrieval remains 100% tenant-isolated and testable locally with zero external vector DB.
