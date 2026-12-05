import json
import time
from typing import TypeVar
from pydantic import BaseModel
from app.llm.interfaces import LLMProvider, LLMTextResponse, LLMUsage

T = TypeVar("T", bound=BaseModel)


class MockLLMProvider(LLMProvider):
    """
    Deterministic offline LLM provider for unit/integration tests and local dev
    without paid API keys. Never fabricates live API calls.
    """

    def __init__(self, model: str = "mock-deterministic-v1") -> None:
        self._model = model

    @property
    def provider_name(self) -> str:
        return "mock"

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
        start = time.perf_counter()
        input_tokens = max(1, (len(system_prompt) + len(user_prompt)) // 4)
        text = f"[MOCK:{self._model}] Deterministic response for prompt length {len(user_prompt)}."
        output_tokens = max(1, len(text) // 4)
        duration_ms = int((time.perf_counter() - start) * 1000)
        return LLMTextResponse(
            text=text,
            usage=LLMUsage(
                provider=self.provider_name,
                model=self.model_name,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                estimated_cost_usd=0.0,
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
        # If caller passes a JSON payload in user_prompt for deterministic testing, parse it;
        # otherwise construct a minimal valid model instance.
        start = time.perf_counter()
        input_tokens = max(1, (len(system_prompt) + len(user_prompt)) // 4)
        try:
            data = json.loads(user_prompt)
            instance = response_model.model_validate(data)
        except Exception:
            instance = response_model.model_validate({})
        duration_ms = int((time.perf_counter() - start) * 1000)
        return instance, LLMUsage(
            provider=self.provider_name,
            model=self.model_name,
            input_tokens=input_tokens,
            output_tokens=50,
            estimated_cost_usd=0.0,
            duration_ms=duration_ms,
        )
