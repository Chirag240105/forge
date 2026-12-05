from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any
from app.domain.contracts import (
    AgentResult,
    AuthorizedDocumentInput,
    PlannedTask,
)
from app.domain.enums import AgentType
from app.llm.interfaces import LLMProvider, TokenBudgetTracker


@dataclass
class AgentExecutionContext:
    organization_id: str
    project_id: str
    package_id: str
    objective_id: str
    execution_id: str
    raw_request: str
    package_context: dict[str, Any]
    documents: list[AuthorizedDocumentInput]
    bids: list[dict[str, Any]]
    llm: LLMProvider
    budget_tracker: TokenBudgetTracker
    prior_results: dict[str, AgentResult] = field(default_factory=dict)


class SpecialistAgent(ABC):
    agent_type: AgentType
    agent_version: str = "1.0.0"
    prompt_version: str = "v1"

    @abstractmethod
    async def execute(self, task: PlannedTask, ctx: AgentExecutionContext) -> AgentResult:
        ...
