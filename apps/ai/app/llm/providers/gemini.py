import json
import time
from typing import TypeVar
import httpx
from pydantic import BaseModel
from tenacity import retry, stop_after_attempt, wait_exponential
from app.config.settings import get_settings
from app.llm.interfaces import LLMProvider, LLMTextResponse, LLMUsage

T = TypeVar("T", bound=BaseModel)


class GeminiProvider(LLMProvider):
    """
    Google Gemini REST API adapter using the v1beta generateContent endpoint.
    Enforces request timeouts, bounded retries, and token/cost accounting per call.
    """

    def __init__(
        self,
        model: str,
        api_key: str,
        base_url: str = "https://generativelanguage.googleapis.com/v1beta",
    ) -> None:
        self._model = model
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")

    @property
    def provider_name(self) -> str:
        """Canonical provider identifier recorded in agent execution metadata."""
        return "gemini"

    @property
    def model_name(self) -> str:
        """Configured Gemini model name (e.g., gemini-2.5-flash)."""
        return self._model

    async def _invoke_generate_content(
        self,
        system_prompt: str,
        user_prompt: str,
        temperature: float,
        max_tokens: int,
        response_mime_type: str | None = None,
    ) -> tuple[str, LLMUsage]:
        """Calls Gemini generateContent with retries and extracts text + token usage."""
        settings = get_settings()
        endpoint = f"{self._base_url}/models/{self._model}:generateContent"

        generation_config: dict[str, object] = {
            "temperature": temperature,
            "maxOutputTokens": max_tokens,
        }
        if response_mime_type:
            generation_config["responseMimeType"] = response_mime_type

        payload = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": generation_config,
        }

        @retry(
            stop=stop_after_attempt(max(1, settings.LLM_MAX_RETRIES)),
            wait=wait_exponential(multiplier=0.5, min=0.5, max=4),
            reraise=True,
        )
        async def _call() -> dict:
            # Pass the Gemini API key via header rather than query string so it never leaks in URL logs.
            async with httpx.AsyncClient(timeout=settings.LLM_TIMEOUT_SECONDS) as client:
                resp = await client.post(
                    endpoint,
                    headers={
                        "x-goog-api-key": self._api_key,
                        "content-type": "application/json",
                    },
                    json=payload,
                )
                resp.raise_for_status()
                return resp.json()

        start = time.perf_counter()
        data = await _call()
        duration_ms = int((time.perf_counter() - start) * 1000)

        candidates = data.get("candidates", [])
        if not candidates:
            raise ValueError("Gemini API returned no candidates")
        parts = candidates[0].get("content", {}).get("parts", [])
        text = "".join(str(part.get("text", "")) for part in parts)

        usage_meta = data.get("usageMetadata", {})
        in_tok = int(usage_meta.get("promptTokenCount", 0))
        out_tok = int(usage_meta.get("candidatesTokenCount", 0))
        # Conservative Flash-tier estimate; authoritative billing comes from Google Cloud Billing.
        est_cost = round((in_tok * 0.00000015) + (out_tok * 0.0000006), 6)

        usage = LLMUsage(
            provider=self.provider_name,
            model=str(data.get("modelVersion") or self.model_name),
            input_tokens=in_tok,
            output_tokens=out_tok,
            estimated_cost_usd=est_cost,
            duration_ms=duration_ms,
        )
        return text, usage

    async def generate_text(
        self,
        system_prompt: str,
        user_prompt: str,
        temperature: float | None = None,
        max_tokens: int | None = None,
    ) -> LLMTextResponse:
        """Generates a plain-text completion from Gemini."""
        settings = get_settings()
        temp = settings.LLM_TEMPERATURE if temperature is None else temperature
        max_tok = settings.LLM_MAX_TOKENS if max_tokens is None else max_tokens
        text, usage = await self._invoke_generate_content(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            temperature=temp,
            max_tokens=max_tok,
        )
        return LLMTextResponse(text=text, usage=usage)

    async def generate_structured(
        self,
        system_prompt: str,
        user_prompt: str,
        response_model: type[T],
        temperature: float | None = None,
        max_tokens: int | None = None,
    ) -> tuple[T, LLMUsage]:
        """Requests JSON output from Gemini and validates it against the Pydantic model."""
        settings = get_settings()
        temp = settings.LLM_TEMPERATURE if temperature is None else temperature
        max_tok = settings.LLM_MAX_TOKENS if max_tokens is None else max_tokens
        schema_hint = json.dumps(response_model.model_json_schema(), indent=2)
        augmented_system = (
            f"{system_prompt}\n\nRespond ONLY with valid JSON matching this schema:\n{schema_hint}"
        )
        text, usage = await self._invoke_generate_content(
            system_prompt=augmented_system,
            user_prompt=user_prompt,
            temperature=temp,
            max_tokens=max_tok,
            response_mime_type="application/json",
        )
        parsed = response_model.model_validate_json(text)
        return parsed, usage
