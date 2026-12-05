# ADR-002: LLM Provider Abstraction and Fallback Policy

- **Status:** Accepted
- **Date:** 2026-12-05
- **Owner:** Forge AI Engineering

## Context
No single LLM provider/model is permanently locked in. Forge must operate within an initial ~USD 100 budget, support deterministic offline testing without paid API keys, and allow switching models per task complexity (extraction vs. reasoning).

## Decision
Define a minimal `LLMProvider` interface in `apps/ai/app/llm/interfaces.py` supporting `generate_text`, `generate_structured`, token usage, cost estimation, timeouts, and retries. Implement a deterministic `MockLLMProvider` for local development/tests and a Google Gemini REST adapter (`GeminiProvider`) configurable via environment variables (`LLM_PROVIDER=gemini`, `LLM_MODEL=gemini-2.5-flash`, `LLM_API_KEY`, `LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta`).

## Alternatives Considered
- **LangChain chat models everywhere:** Adds heavy dependency coupling and obscures token/cost accounting.
- **Direct vendor SDK calls in agents:** Couples all specialist agents to one SDK.

## Consequences
- Agents never import vendor SDKs directly.
- Per-objective token and cost ceilings are enforced centrally in the LLM layer.
- Live provider calls require valid credentials; tests run deterministically with `LLM_PROVIDER=mock`.
