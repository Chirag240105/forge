from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

_ROOT_ENV = Path(__file__).resolve().parents[4] / ".env"


class Settings(BaseSettings):
    """Typed environment configuration for the Forge Python AI Service."""

    model_config = SettingsConfigDict(
        env_file=(str(_ROOT_ENV), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ENVIRONMENT: str = "development"
    AI_PORT: int = 8000
    LOG_LEVEL: str = "INFO"

    # Shared secret used to authenticate requests coming from the TypeScript Business API.
    INTERNAL_SERVICE_SECRET: str = "dev-only-internal-service-secret-change-me"

    # LLM configuration: "mock" for deterministic tests, "gemini" for Google Gemini API.
    LLM_PROVIDER: str = "mock"
    LLM_MODEL: str = "gemini-2.5-flash"
    LLM_API_KEY: str = ""
    LLM_BASE_URL: str = "https://generativelanguage.googleapis.com/v1beta"
    LLM_TEMPERATURE: float = 0.1
    LLM_MAX_TOKENS: int = 2000
    LLM_TIMEOUT_SECONDS: float = 30.0
    LLM_MAX_RETRIES: int = 2

    # Hard per-objective safety ceilings to keep inference spend bounded.
    OBJECTIVE_MAX_COST_USD: float = 2.0
    OBJECTIVE_MAX_TOKENS: int = 50000
    MAX_TASKS_PER_OBJECTIVE: int = 8

    # Checkpoint persistence backend: "memory" for tests, "mongo" for durable recovery.
    CHECKPOINT_BACKEND: str = "memory"
    MONGODB_URI: str = "mongodb://localhost:27017/?replicaSet=rs0&directConnection=true"
    MONGODB_DB: str = "forge"


@lru_cache
def get_settings() -> Settings:
    """Returns a cached Settings instance parsed once from environment variables."""
    return Settings()
