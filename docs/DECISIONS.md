# Forge — Architecture Decision Register

**Version:** 1.0  
**Purpose:** Record decisions, assumptions, and unresolved choices so implementation does not silently turn proposals into commitments.

---

## Confirmed decisions

| Decision | Current position |
|---|---|
| Product | Forge |
| Product category | Autonomous project intelligence for construction procurement |
| Initial market | General construction procurement and data-center construction |
| Deployment | Cloud-first |
| Autonomy | Recommendation-first; humans approve consequential actions |
| Business backend language | TypeScript |
| AI services | Python + FastAPI |
| Application database | MongoDB Atlas |
| File/object storage | AWS S3 |
| Orchestration | LangGraph |
| Initial budget | Approximately USD 100 |

## Proposed, not yet confirmed

| Decision | Proposal | What must be evaluated |
|---|---|---|
| Frontend | Next.js + TypeScript | Team familiarity, deployment, UI needs |
| TS API framework | Node.js + Express | Validation, maintainability, auth integration |
| Vector database | Qdrant | Retrieval quality, filters, operating cost |
| Contract validation | JSON Schema + Zod + Pydantic | Single source of truth and code generation |
| Containerization | Docker | Local reproducibility and deployment |
| Cloud runtime | Managed containers, potentially ECS/Fargate | Cost, operational effort, regional availability |

## Open decisions

1. LLM provider/model and fallback policy.
2. Document parsing and OCR providers/libraries.
3. Durable queue technology.
4. LangGraph checkpoint backend.
5. Authentication and session strategy.
6. Hosting topology for web, API, and AI worker.
7. Qdrant hosting or whether to defer it.
8. Currency conversion and evaluation policy.
9. Data retention, backup, and deletion policy.
10. Detailed role/permission matrix.

## ADR template

For each decision, record:
- **ID and title**
- **Status:** proposed / accepted / superseded
- **Context:** problem and constraints
- **Decision:** selected option
- **Alternatives:** options considered
- **Consequences:** trade-offs and operational impact
- **Date and owner**
