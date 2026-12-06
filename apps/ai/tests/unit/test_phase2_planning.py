import pytest

from app.domain.contracts import ObjectiveExecutionRequest
from app.orchestration.graph import run_objective_workflow
from app.orchestration.planner import build_execution_plan


@pytest.mark.asyncio
async def test_missing_documents_and_bids_transitions_to_awaiting_clarification():
    req = ObjectiveExecutionRequest(
        executionId="exec-clarify-1",
        correlationId="corr-clarify-1",
        organizationId="org-1",
        projectId="proj-1",
        packageId="pkg-1",
        objectiveId="obj-1",
        rawRequest="Compare bids for 480V switchgear.",
        authorizedDocuments=[],
        bids=[],
    )
    state = await run_objective_workflow(req)
    assert state["status"] == "AWAITING_CLARIFICATION"
    assert len(state["synthesis"]["openQuestions"]) >= 2


def test_planner_skips_product_discovery_when_alternatives_not_requested():
    req = ObjectiveExecutionRequest(
        executionId="exec-plan-1",
        correlationId="corr-plan-1",
        organizationId="org-1",
        projectId="proj-1",
        packageId="pkg-1",
        objectiveId="obj-1",
        rawRequest="Compare bids and check spec compliance.",
        authorizedDocuments=[],
        bids=[],
    )
    plan = build_execution_plan(req)
    agent_types = {t.agentType.value for t in plan.tasks}
    assert "PRODUCT_DISCOVERY" not in agent_types
    assert all(t.maxAttempts == 2 for t in plan.tasks)
