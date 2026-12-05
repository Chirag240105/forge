# Forge agent rules

`CLAUDE.md` and `AGENTS.md` are identical. Change one, change both.

## What this is
Evidence-driven procurement intelligence for construction, built for the Kaya AI Grand Challenge (Track 03, Vertical Agents). **Round 1 closes Sun 6 Dec 2026, 11:45pm IST.**

Every entry must return structured output, be callable as an MCP server, cite sources, give confidence scores, hand off to a human when unsure, never invent anything, be easy to run, and name its models with cost and time per run. Judged on accuracy, customer value, trustworthiness and build quality.

## Layout
| Path | What | Port |
|---|---|---|
| `apps/api` | Express 5 + TypeScript business API, MongoDB, S3 | 4000 |
| `apps/ai` | FastAPI + LangGraph agents | 8000 |
| `apps/web` | React + Vite web UI | 3000 (must match `CORS_ORIGINS`) |
| `apps/mcp` | MCP server over the business API | stdio |
| `packages/contracts` | JSON Schemas shared by the services | |

## Run
1. `scripts/install/setup-dev.sh` (once)
2. `docker compose up -d`
3. `cd apps/ai && .venv/bin/uvicorn app.main:app --port 8000` (needs `LLM_PROVIDER=gemini` to use the model; tests use `mock`)
4. `scripts/dev/with-env.sh npm --prefix apps/api run dev` (fills `AWS_*` from older `S3_*` names)
5. `npm --prefix apps/web run dev`

## Verify before claiming done
- `npm --prefix apps/api run typecheck && npm --prefix apps/api test`
- `cd apps/ai && .venv/bin/python -m pytest`
- `npm --prefix apps/web run build && npm --prefix apps/web run test:e2e`
- `npm --prefix apps/mcp run build`
- For UI work, look at screenshots (Playwright MCP) at 1440 and 390 px.

## Rules
- Never print, commit or paste `.env` values. Refer to secrets by key name only.
- AWS budget is USD 100. Do not create AWS resources or add paid services without asking. CI gets no AWS or LLM secrets.
- Ask before pushing, merging, opening a PR or installing. Work on feature branches off `developing`.
- AI proposes, the business API validates, humans approve. Do not bypass the approval step.
- The UI and MCP server show evidence, confidence and human-review flags exactly as the API returns them. Never fill gaps with made-up values.
- No em dashes in docs, UI copy, comments or commit messages.
- No AI attribution lines in commits or PR descriptions.
