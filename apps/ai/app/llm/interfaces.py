from abc import ABC, abstractmethod
from typing import TypeVar
from pydantic import BaseModel, Field
from app.core.exceptions import BudgetExceededError

T = TypeVar("T", bound=BaseModel)


class LLMUsage(BaseModel):
    provider: str
    model: str
    input_tokens: int = Field(default=0, ge=0)
    output_tokens: int = Field(default=0, ge=0)
    estimated_cost_usd: float = Field(default=0.0, ge=0.0)
    duration_ms: int = Field(default=0, ge=0)


class LLMTextResponse(BaseModel):
    text: str
    usage: LLMUsage


class TokenBudgetTracker:
    """Enforces per-objective token and estimated cost ceilings."""

    def __init__(self, max_tokens: int, max_cost_usd: float) -> None:
        self.max_tokens = max_tokens
        self.max_cost_usd = max_cost_usd
        self.total_input_tokens = 0
        self.total_output_tokens = 0
        self.total_cost_usd = 0.0

    def record(self, usage: LLMUsage) -> None:
        next_tokens = self.total_input_tokens + self.total_output_tokens + usage.input_tokens + usage.output_tokens
        next_cost = self.total_cost_usd + usage.estimated_cost_usd
        if next_tokens > self.max_tokens:
            raise BudgetExceededError(
                f"Objective token ceiling exceeded ({next_tokens} > {self.max_tokens})"
            )
        if next_cost > self.max_cost_usd:
            raise BudgetExceededError(
                f"Objective cost ceiling exceeded (${next_cost:.4f} > ${self.max_cost_usd:.4f})"
            )
        self.total_input_tokens += usage.input_tokens
        self.total_output_tokens += usage.output_tokens
        self.total_cost_usd = next_cost


class LLMProvider(ABC):
    """Interchangeable LLM provider interface."""

    @property
    @abstractmethod
    def provider_name(self) -> str:
        ...

    @property
    @abstractmethod
    def model_name(self) -> str:
        ...

    @abstractmethod
    async def generate_text(
        self,
        system_prompt: str,
        user_prompt: str,
        temperature: float | None = None,
        max_tokens: int | None = None,
    ) -> LLMTextResponse:
        ...

    @abstractmethod
    async def generate_structured(
        self,
        system_prompt: str,
        user_prompt: str,
        response_model: type[T],
        temperature: float | None = None,
        max_tokens: int | None = None,
    ) -> tuple[T, LLMUsage]:
        ...
