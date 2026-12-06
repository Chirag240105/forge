# Forge Testing Guide

## 1. Business API (`apps/api`)
```powershell
cd apps/api
npm run typecheck
npm test
```
Covers:
- `tests/unit/money-and-contracts.test.ts` (6 tests): Deterministic decimal math & JSON Schema contract validation.
- `tests/integration/objective-index.test.ts` (1 test): Objective persistence & indexing.
- `tests/integration/vertical-slice-and-isolation.test.ts` (1 test): Full Project -> Switchgear Package -> Upload -> Objective -> Execute -> Approval -> PDF Report vertical slice + cross-tenant isolation.

## 2. Python AI Service (`apps/ai`)
```powershell
cd apps/ai
.\.venv\Scripts\python.exe -m pytest -v
```
Covers 26 tests across:
- `tests/unit/test_agents_and_verification.py` (7 tests)
- `tests/unit/test_gemini_provider.py` (2 tests)
- `tests/unit/test_model_extraction.py` (14 tests)
- `tests/unit/test_orchestration_and_contracts.py` (3 tests)

## 3. Web Frontend (`apps/web`)
```powershell
cd apps/web
npm run build
```

## 4. MCP Server (`apps/mcp`)
```powershell
cd apps/mcp
npm run build
```

## 5. Real-Service vs. Mocked Coverage
- **Unit & Integration Suites**: Run deterministically using `LLM_PROVIDER=mock` and in-memory/test stores where external credentials are not required.
- **Live Services**: When `.env` is configured with `MONGODB_URI`, `AWS_ACCESS_KEY_ID`/`S3_ACCESS_KEY_ID`, and `GEMINI_API_KEY`, the API, S3 presigned uploads, and Gemini-backed LangGraph Conductor run against live MongoDB Atlas, AWS S3 (`forge-documents-hack`, `us-east-1`), and Google Gemini (`gemini-2.5-flash`).
