import json
from pathlib import Path
from fastapi.testclient import TestClient
import jsonschema
import pytest
from app.config.settings import get_settings
from app.core.exceptions import PlanValidationError
from app.domain.contracts import (
    AuthorizedDocumentInput,
    ExecutionPlan,
    ObjectiveExecutionRequest,
    PlannedTask,
)
from app.domain.enums import AgentType
from app.main import app
from app.orchestration.graph import resume_objective_workflow, run_objective_workflow
from app.orchestration.planner import build_execution_plan, validate_execution_plan
from app.persistence.checkpointing import InMemoryCheckpointStore, set_checkpoint_store


def _load_schema(name: str) -> dict:
    root = Path(__file__).resolve().parents[4]
    return json.loads((root / "packages" / "contracts" / "schemas" / name).read_text(encoding="utf-8"))


def test_planner_rejects_cyclic_dag():
    bad_plan = ExecutionPlan(
        objectiveId="obj-1",
        tasks=[
            PlannedTask(
                taskKey="t1",
                agentType=AgentType.DOCUMENT_INTELLIGENCE,
                description="Task 1",
                dependsOn=["t2"],
            ),
            PlannedTask(
                taskKey="t2",
                agentType=AgentType.BID_ANALYSIS,
                description="Task 2",
                dependsOn=["t1"],
            ),
        ],
    )
    with pytest.raises(PlanValidationError, match="cycle"):
        validate_execution_plan(bad_plan)


@pytest.mark.asyncio
async def test_langgraph_workflow_and_checkpoint_resume_and_contract_compliance():
    store = InMemoryCheckpointStore()
    set_checkpoint_store(store)

    req = ObjectiveExecutionRequest(
        correlationId="corr-123",
        organizationId="org-1",
        projectId="proj-1",
        packageId="pkg-1",
        objectiveId="obj-1",
        executionId="exec-graph-001",
        rawRequest="Evaluate the supplier bids for the 480V switchgear package, check technical compliance, and assess delivery risks.",
        packageContext={"currency": "USD"},
        authorizedDocuments=[
            AuthorizedDocumentInput(
                documentId="doc-spec",
                documentVersionId="ver-spec",
                name="Spec.pdf",
                documentType="TECHNICAL_SPECIFICATION",
                pages=[{"page": 1, "section": "Ratings", "text": "Busbar 4000 A, Rated voltage 480 V"}],
            ),
            AuthorizedDocumentInput(
                documentId="doc-b1",
                documentVersionId="ver-b1",
                name="BidA.pdf",
                documentType="BID_SUBMISSION",
                vendorId="v1",
                pages=[{"page": 1, "section": "Offer", "text": "Busbar 4000 A, Rated voltage 480 V"}],
            ),
        ],
        bids=[
            {"bidId": "b1", "vendorId": "v1", "currency": "USD", "quotedTotal": "125000.00", "leadTimeWeeks": 12}
        ],
    )

    plan = build_execution_plan(req)
    assert any(t.agentType == AgentType.BID_ANALYSIS for t in plan.tasks)
    assert any(t.agentType == AgentType.SPECIFICATION_COMPLIANCE for t in plan.tasks)
    assert any(t.agentType == AgentType.DELIVERY_RISK for t in plan.tasks)

    final_state = await run_objective_workflow(req)
    assert final_state["status"] == "AWAITING_HUMAN_REVIEW"
    assert len(final_state["agent_results"]) >= 3

    # Validate every emitted agent result against shared JSON Schema
    schemas_dir = Path(__file__).resolve().parents[4] / "packages" / "contracts" / "schemas"
    ev_schema = _load_schema("evidence-reference.v1.json")
    finding_schema = _load_schema("finding.v1.json")
    agent_schema = _load_schema("agent-result.v1.json")
    registry = {
        ev_schema["$id"]: ev_schema,
        finding_schema["$id"]: finding_schema,
        "evidence-reference.v1.json": ev_schema,
        "finding.v1.json": finding_schema,
    }
    resolver = jsonschema.RefResolver.from_schema(agent_schema, store=registry)
    for res in final_state["agent_results"]:
        jsonschema.validate(instance=res, schema=agent_schema, resolver=resolver)

    # Verify checkpoint was saved and resume completes without duplicating results
    saved = store.load("exec-graph-001")
    assert saved is not None
    resumed_state = await resume_objective_workflow("exec-graph-001")
    assert len(resumed_state["agent_results"]) == len(final_state["agent_results"])


def test_internal_api_requires_service_token():
    client = TestClient(app)
    health = client.get("/health")
    assert health.status_code == 200

    unauth = client.post("/internal/v1/document-processing", json={})
    assert unauth.status_code == 401

    secret = get_settings().INTERNAL_SERVICE_SECRET
    ok = client.post(
        "/internal/v1/document-processing",
        headers={"x-internal-token": secret},
        json={
            "correlationId": "c1",
            "organizationId": "o1",
            "projectId": "p1",
            "documentId": "d1",
            "documentVersionId": "v1",
            "fileName": "test.csv",
            "mimeType": "text/csv",
            "contentBase64": "aXRlbSxwcmljZQpTd2l0Y2hnZWFyLDEyNTAwMA==",
        },
    )
    assert ok.status_code == 200
    assert ok.json()["status"] == "READY"


def test_parse_objective_details_extracts_budget_deadline_and_package():
    from app.orchestration.planner import parse_objective_details

    req = ObjectiveExecutionRequest(
        executionId="exec-parse-1",
        correlationId="corr-test-1",
        organizationId="org-1",
        projectId="proj-1",
        packageId="pkg-1",
        objectiveId="obj-1",
        rawRequest="Get the 480V LV switchgear package for Project Orion ordered by March 15, 2027 within ₹50 lakh.",
        authorizedDocuments=[],
        bids=[],
    )
    parsed = parse_objective_details(req)
    assert parsed["budget"] == "₹50 lakh"
    assert parsed["deadline"] == "March 15, 2027"
    assert "switchgear package" in (parsed["package"] or "").lower()
    assert "480v" in parsed["constraints"]
    assert len(parsed["missing_information"]) >= 2


@pytest.mark.asyncio
async def test_resume_with_updated_inputs_invalidates_only_affected_tasks():
    from app.domain.contracts import AuthorizedDocumentInput
    from app.orchestration.graph import resume_with_updated_inputs, run_objective_workflow
    from app.persistence.checkpointing import get_checkpoint_store

    req = ObjectiveExecutionRequest(
        executionId="exec-selective-resume",
        correlationId="corr-test-2",
        organizationId="org-1",
        projectId="proj-1",
        packageId="pkg-1",
        objectiveId="obj-1",
        rawRequest="Compare bids and check delivery risk for 480V switchgear.",
        authorizedDocuments=[
            AuthorizedDocumentInput(
                documentId="doc-sr-1",
                documentVersionId="doc-sr-1-v1",
                documentType="BID_SUBMISSION",
                name="Bid.pdf",
                pages=[{"page": 1, "text": "Base price: INR 100000. Lead time: 4 weeks."}],
            )
        ],
        bids=[],
    )
    initial_state = await run_objective_workflow(req)
    assert "analyze-bids" in initial_state["completed_task_keys"]
    assert "assess-delivery-risk" in initial_state["completed_task_keys"]

    resumed_state = await resume_with_updated_inputs(
        "exec-selective-resume",
        invalidated_task_keys=["analyze-bids"],
    )
    assert "analyze-bids" in resumed_state["completed_task_keys"]
    assert "assess-delivery-risk" in resumed_state["completed_task_keys"]
    assert get_checkpoint_store().load("exec-selective-resume") is not None
