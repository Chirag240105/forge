from unittest.mock import AsyncMock, MagicMock, patch
from pydantic import BaseModel
import pytest
from app.config.settings import get_settings
from app.llm.factory import get_llm_provider
from app.llm.providers.gemini import GeminiProvider


class _SampleStructuredOutput(BaseModel):
    recommendation: str
    confidence: float


def test_factory_selects_gemini_when_configured(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "gemini")
    monkeypatch.setenv("LLM_MODEL", "gemini-2.5-flash")
    monkeypatch.setenv("LLM_API_KEY", "test-gemini-key")
    get_settings.cache_clear()
    try:
        provider = get_llm_provider()
        assert isinstance(provider, GeminiProvider)
        assert provider.provider_name == "gemini"
        assert provider.model_name == "gemini-2.5-flash"
    finally:
        get_settings.cache_clear()


@pytest.mark.asyncio
async def test_gemini_provider_formats_request_and_parses_usage():
    provider = GeminiProvider(
        model="gemini-2.5-flash",
        api_key="test-gemini-key",
        base_url="https://generativelanguage.googleapis.com/v1beta",
    )

    mock_response = MagicMock()
    mock_response.raise_for_status = MagicMock()
    mock_response.json.return_value = {
        "candidates": [
            {
                "content": {
                    "parts": [{"text": '{"recommendation": "Review Vendor A", "confidence": 0.91}'}]
                }
            }
        ],
        "usageMetadata": {
            "promptTokenCount": 120,
            "candidatesTokenCount": 30,
        },
    }

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = mock_response

    with patch("app.llm.providers.gemini.httpx.AsyncClient", return_value=mock_client):
        result, usage = await provider.generate_structured(
            system_prompt="Return JSON.",
            user_prompt="Evaluate bids.",
            response_model=_SampleStructuredOutput,
        )

    assert result.recommendation == "Review Vendor A"
    assert result.confidence == 0.91
    assert usage.provider == "gemini"
    assert usage.model == "gemini-2.5-flash"
    assert usage.input_tokens == 120
    assert usage.output_tokens == 30
    assert usage.estimated_cost_usd > 0

    call_kwargs = mock_client.post.call_args.kwargs
    assert call_kwargs["headers"]["x-goog-api-key"] == "test-gemini-key"
    assert call_kwargs["json"]["generationConfig"]["responseMimeType"] == "application/json"
