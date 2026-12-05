from app.config.settings import get_settings
from app.llm.interfaces import LLMProvider
from app.llm.providers.gemini import GeminiProvider
from app.llm.providers.mock_provider import MockLLMProvider


def get_llm_provider() -> LLMProvider:
    """
    Factory returning the configured LLM provider.
    Defaults to MockLLMProvider when LLM_PROVIDER=mock or no API key is set so
    local tests never require paid cloud credentials.
    """
    settings = get_settings()
    provider = settings.LLM_PROVIDER.lower().strip()
    if provider == "mock" or not settings.LLM_API_KEY:
        return MockLLMProvider(model=settings.LLM_MODEL or "mock-deterministic-v1")
    if provider == "gemini":
        return GeminiProvider(
            model=settings.LLM_MODEL or "gemini-2.5-flash",
            api_key=settings.LLM_API_KEY,
            base_url=settings.LLM_BASE_URL,
        )
    raise ValueError(f"Unsupported LLM_PROVIDER: {settings.LLM_PROVIDER}")
