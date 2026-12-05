import json
import time
from typing import TypeVar
import httpx
from pydantic import BaseModel
from tenacity import retry, stop_after_attempt, wait_exponential
from app.config.settings import get_settings
from app.llm.interfaces import LLMProvider, LLMTextResponse, LLMUsage

T = TypeVar("T", bound=BaseModel)


class OpenAICompatibleProvider(LLMProvider):
    """
    OpenAI-compatible REST adapter (works with OpenAI, Azure OpenAI, vLLM, etc.).
    Enforces timeouts, bounded retries, and explicit token/cost accounting.
    """

    def __init__(self, model: str, api_key: str, base_url: str) -> None:
        self._model = model
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")

    @property
    def provider_name(self) -> str:
        return "openai-compatible"

    @property
    def model_name(self) -> str:
        return self._model

    async def generate_text(
        self,
        system_prompt: str,
        user_prompt: str,
        temperature: float | None = None,
        max_tokens: int | None = None,
    ) -> LLMTextResponse:
        settings = get_settings()
        temp = settings.LLM_TEMPERATURE if temperature is None else temperature
        max_tok = settings.LLM_MAX_TOKENS if max_tokens is None else max_tokens

        @retry(
            stop=stop_after_attempt(max(1, settings.LLM_MAX_RETRIES)),
            wait=wait_exponential(multiplier=0.5, min=0.5, max=4),
            reraise=True,
        )
        async def _call() -> dict:
            async with httpx.AsyncClient(timeout=settings.LLM_TIMEOUT_SECONDS) as client:
                resp = await client.post(
                    f"{self._base_url}/chat/completions",
                    headers={"Authorization": f"Bearer {self._api_key}"},
                    json={
                        "model": self._model,
                        "temperature": temp,
                        "max_tokens": max_tok,
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_prompt},
                        ],
                    },
                )
                resp.raise_for_status()
                return resp.json()

        start = time.perf_counter()
        data = await _call()
        duration_ms = int((time.perf_counter() - start) * 1000)

        content = data["choices"][0]["message"]["content"]
        usage_raw = data.get("usage", {})
        in_tok = int(usage_raw.get("prompt_tokens", 0))
        out_tok = int(usage_raw.get("completion_tokens", 0))
        # Conservative estimate; actual billing must come from provider dashboard
        est_cost = round((in_tok * 0.000001) + (out_tok * 0.000002), 6)

        return LLMTextResponse(
            text=content,
            usage=LLMUsage(
                provider=self.provider_name,
                model=self.model_name,
                input_tokens=in_tok,
                output_tokens=out_tok,
                estimated_cost_usd=est_cost,
                duration_ms=duration_ms,
            ),
        )

    async def generate_structured(
        self,
        system_prompt: str,
        user_prompt: str,
        response_model: type[T],
        temperature: float | None = None,
        max_tokens: int | None = None,
    ) -> tuple[T, LLMUsage]:
        schema_hint = json.dumps(response_model.model_json_schema(), indent=2)
        augmented_system = (
            f"{system_prompt}\n\nRespond ONLY with valid JSON matching this schema:\n{schema_hint}"
        )
        resp = await self.generate_text(
            augmented_system, user_prompt, temperature=temperature, max_tokens=max_tokens
        )
        parsed = response_model.model_validate_json(resp.text)
        return parsed, resp.usage
