import time
from app.agents.base import AgentExecutionContext, SpecialistAgent
from app.domain.contracts import (
    AgentResult,
    ExecutionMetadata,
    Finding,
    PlannedTask,
)
from app.domain.enums import (
    AgentStatus,
    AgentType,
    AssessmentType,
    FindingCategory,
    SeverityType,
)


class ProductDiscoveryAgent(SpecialistAgent):
    """
    Identifies candidate product alternatives only when authorized catalog
    sources are configured. Never invents manufacturers, models, or availability.
    """

    agent_type = AgentType.PRODUCT_DISCOVERY
    agent_version = "1.0.0"
    prompt_version = "product-discovery-v1"

    async def execute(self, task: PlannedTask, ctx: AgentExecutionContext) -> AgentResult:
        start = time.perf_counter()
        findings = [
            Finding(
                findingId="prod-disc-001",
                category=FindingCategory.PRODUCT_DISCOVERY,
                subject="Alternative equipment sourcing",
                claim="No external manufacturer catalog integration is enabled in MVP; alternative product discovery requires engineer-supplied datasheets.",
                assessment=AssessmentType.UNKNOWN,
                severity=SeverityType.INFO,
                confidence=1.0,
                evidence=[],
                limitations=["External catalog search is disabled to prevent unverified product claims."],
                isInference=False,
                requiresHumanReview=True,
            )
        ]

        duration_ms = int((time.perf_counter() - start) * 1000)
        return AgentResult(
            schemaVersion="1.0",
            taskId=task.taskKey,
            objectiveId=ctx.objective_id,
            projectId=ctx.project_id,
            packageId=ctx.package_id,
            agentId=self.agent_type,
            agentVersion=self.agent_version,
            status=AgentStatus.NEEDS_INPUT,
            summary="External product catalog not configured; flagged for engineer input.",
            findings=findings,
            warnings=[],
            unknowns=["Authorized manufacturer catalog source not configured."],
            requiresHumanReview=True,
            executionMetadata=ExecutionMetadata(
                provider="deterministic",
                model="catalog-policy-v1",
                promptVersion=self.prompt_version,
                durationMs=duration_ms,
                inputTokens=0,
                outputTokens=0,
                estimatedCostUsd=0.0,
            ),
        )
