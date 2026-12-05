from app.config.settings import get_settings
from app.llm.interfaces import LLMProvider
from app.llm.providers.mock_provider import MockLLMProvider
from app.llm.providers.openai_compatible import OpenAICompatibleProvider


def get_llm_provider() -> LLMProvider:
    settings = get_settings()
    provider = settings.LLM_PROVIDER.lower().strip()
    if provider == "mock" or not settings.LLM_API_KEY:
        return MockLLMProvider(model=settings.LLM_MODEL or "mock-deterministic-v1")
    if provider in ("openai", "openai-compatible"):
        return OpenAICompatibleProvider(
            model=settings.LLM_MODEL or "gpt-4o-mini",
            api_key=settings.LLM_API_KEY,
            base_url=settings.LLM_BASE_URL,
        )
    raise ValueError(f"Unsupported LLM_PROVIDER: {settings.LLM_PROVIDER}")
