# Forge Python AI Service (`apps/ai`)

Internal FastAPI + LangGraph service responsible for document extraction, bounded task planning, specialist agent execution, evidence verification, and synthesis.

## Endpoints (Internal Only)
- `GET /health` — Health check.
- `POST /internal/v1/document-processing` — Parses PDF, DOCX, XLSX, CSV, TXT bytes preserving page/section references.
- `POST /internal/v1/objective-executions` — Runs the LangGraph workflow (`validate_request -> interpret_objective -> create_plan -> execute_agents -> verify_evidence -> synthesize`).
- `POST /internal/v1/executions/{execution_id}/resume` — Resumes from a saved checkpoint without re-running completed tasks.
- `GET /internal/v1/executions/{execution_id}` — Returns checkpointed execution status.

## LLM Provider Abstraction
Configured via `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY`, `LLM_BASE_URL`, `OBJECTIVE_MAX_TOKENS`, and `OBJECTIVE_MAX_COST_USD`.
