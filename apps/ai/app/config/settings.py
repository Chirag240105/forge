from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    ENVIRONMENT: str = "development"
    AI_PORT: int = 8000
    LOG_LEVEL: str = "INFO"

    INTERNAL_SERVICE_SECRET: str = "dev-only-internal-service-secret-change-me"

    LLM_PROVIDER: str = "mock"
    LLM_MODEL: str = "mock-deterministic-v1"
    LLM_API_KEY: str = ""
    LLM_BASE_URL: str = "https://api.openai.com/v1"
    LLM_TEMPERATURE: float = 0.1
    LLM_MAX_TOKENS: int = 2000
    LLM_TIMEOUT_SECONDS: float = 30.0
    LLM_MAX_RETRIES: int = 2

    OBJECTIVE_MAX_COST_USD: float = 2.0
    OBJECTIVE_MAX_TOKENS: int = 50000
    MAX_TASKS_PER_OBJECTIVE: int = 8

    CHECKPOINT_BACKEND: str = "memory"  # "memory" or "mongo"
    MONGODB_URI: str = "mongodb://localhost:27017/?replicaSet=rs0&directConnection=true"
    MONGODB_DB: str = "forge"


@lru_cache
def get_settings() -> Settings:
    return Settings()
