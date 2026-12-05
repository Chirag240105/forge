from datetime import datetime, timedelta, timezone
import pytest
from app.agents.base import AgentExecutionContext
from app.agents.bid_analysis.agent import BidAnalysisAgent
from app.agents.delivery_risk.agent import DeliveryRiskAgent
from app.agents.specification_compliance.agent import (
    SpecificationComplianceAgent,
    normalize_amperage,
    normalize_voltage_volts,
)
from app.core.exceptions import BudgetExceededError
from app.domain.contracts import (
    AgentResult,
    AuthorizedDocumentInput,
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
from app.llm.interfaces import LLMUsage, TokenBudgetTracker
from app.llm.providers.mock_provider import MockLLMProvider
from app.retrieval.service import ScopedKeywordRetriever
from app.verification.verifier import verify_agent_results


def _make_ctx(docs, bids, package_context=None):
    return AgentExecutionContext(
        organization_id="org-1",
        project_id="proj-1",
        package_id="pkg-1",
        objective_id="obj-1",
        execution_id="exec-1",
        raw_request="Evaluate 480V switchgear bids",
        package_context=package_context or {},
        documents=docs,
        bids=bids,
        llm=MockLLMProvider(),
        budget_tracker=TokenBudgetTracker(max_tokens=10000, max_cost_usd=1.0),
    )


def test_unit_normalization_is_deterministic():
    assert normalize_amperage("4 kA") == 4000.0
    assert normalize_amperage("4000 A") == 4000.0
    assert normalize_voltage_volts("11 kV") == 11000.0
    assert normalize_voltage_volts("480 V") == 480.0


@pytest.mark.asyncio
async def test_bid_analysis_computes_deterministic_totals_and_exclusions():
    docs = [
        AuthorizedDocumentInput(
            documentId="doc-b1",
            documentVersionId="ver-b1",
            name="VendorA-Bid.pdf",
            documentType="BID_SUBMISSION",
            vendorId="v1",
            extractedText="Base price 125000",
            pages=[{"page": 1, "section": "Commercial", "text": "Base price 125000"}],
        )
    ]
    bids = [
        {
            "bidId": "b1",
            "vendorId": "v1",
            "currency": "USD",
            "exclusions": ["Site commissioning"],
            "paymentTerms": "Net 30",
            "validityDays": 60,
            "lineItems": [
                {"description": "Switchgear", "quantity": 2, "unitPrice": "50000.25"},
                {"description": "FAT", "quantity": 1, "unitPrice": "5000.50"},
            ],
        },
        {
            "bidId": "b2",
            "vendorId": "v2",
            "currency": "USD",
            "exclusions": [],
            "lineItems": [
                {"description": "Switchgear", "quantity": 2, "unitPrice": "60000.00"},
            ],
        },
    ]
    ctx = _make_ctx(docs, bids)
    task = PlannedTask(
        taskKey="analyze-bids",
        agentType=AgentType.BID_ANALYSIS,
        description="Compare bids",
        dependsOn=[],
        acceptanceCriteria=[],
    )
    res = await BidAnalysisAgent().execute(task, ctx)
    assert res.status == AgentStatus.SUCCEEDED
    comparison = res.structuredData["bidComparison"]
    assert comparison[0]["computedTotal"] == "105001.00"
    assert comparison[1]["computedTotal"] == "120000.00"
    assert any(f.category == FindingCategory.COMMERCIAL_COMPARISON and "Site commissioning" in f.claim for f in res.findings)


@pytest.mark.asyncio
async def test_spec_compliance_marks_deviation_and_unknown_with_dual_evidence():
    docs = [
        AuthorizedDocumentInput(
            documentId="doc-spec",
            documentVersionId="ver-spec",
            name="480V-Spec.pdf",
            documentType="TECHNICAL_SPECIFICATION",
            pages=[
                {
                    "page": 4,
                    "section": "Electrical Ratings",
                    "text": "Main busbar continuous current: 4000 A\nShort-circuit withstand: 65 kA\nRated voltage: 480 V",
                }
            ],
        ),
        AuthorizedDocumentInput(
            documentId="doc-v1",
            documentVersionId="ver-v1",
            name="Vendor1-Tech.pdf",
            documentType="BID_SUBMISSION",
            vendorId="v1",
            pages=[
                {
                    "page": 2,
                    "section": "Schedule",
                    "text": "Main busbar continuous current: 3200 A\nRated voltage: 480 V",
                }
            ],
        ),
    ]
    ctx = _make_ctx(docs, [])
    task = PlannedTask(
        taskKey="check-spec",
        agentType=AgentType.SPECIFICATION_COMPLIANCE,
        description="Check spec compliance",
        dependsOn=[],
        acceptanceCriteria=[],
    )
    res = await SpecificationComplianceAgent().execute(task, ctx)
    by_subject = {f.subject: f for f in res.findings}

    busbar = by_subject["Busbar Continuous Current — Vendor v1"]
    assert busbar.assessment == AssessmentType.NON_COMPLIANT
    assert len(busbar.evidence) == 2

    scc = by_subject["Short-Circuit Withstand — Vendor v1"]
    assert scc.assessment == AssessmentType.UNKNOWN

    volt = by_subject["Rated Voltage — Vendor v1"]
    assert volt.assessment == AssessmentType.COMPLIANT


@pytest.mark.asyncio
async def test_delivery_risk_calculates_buffer_deterministically():
    req_date = (datetime.now(timezone.utc) + timedelta(weeks=10)).isoformat()
    bids = [
        {"bidId": "b1", "vendorId": "v1", "leadTimeWeeks": 14},
        {"bidId": "b2", "vendorId": "v2", "leadTimeWeeks": None},
    ]
    ctx = _make_ctx([], bids, package_context={"requiredOnSiteDate": req_date})
    task = PlannedTask(
        taskKey="delivery",
        agentType=AgentType.DELIVERY_RISK,
        description="Assess delivery",
        dependsOn=[],
        acceptanceCriteria=[],
    )
    res = await DeliveryRiskAgent().execute(task, ctx)
    assert any(f.assessment == AssessmentType.NON_COMPLIANT for f in res.findings)
    assert any(f.assessment == AssessmentType.UNKNOWN for f in res.findings)


def test_verifier_rejects_compliant_finding_without_evidence():
    unverified_result = AgentResult(
        schemaVersion="1.0",
        taskId="t1",
        objectiveId="obj-1",
        projectId="proj-1",
        packageId="pkg-1",
        agentId=AgentType.SPECIFICATION_COMPLIANCE,
        status=AgentStatus.SUCCEEDED,
        summary="Test",
        findings=[
            Finding(
                findingId="f-bad",
                category=FindingCategory.TECHNICAL_COMPLIANCE,
                subject="Busbar",
                claim="Compliant without proof",
                assessment=AssessmentType.COMPLIANT,
                severity=SeverityType.INFO,
                confidence=0.9,
                evidence=[],
                requiresHumanReview=False,
            )
        ],
        executionMetadata=ExecutionMetadata(
            provider="mock",
            model="m",
            promptVersion="v1",
            durationMs=1,
            inputTokens=0,
            outputTokens=0,
            estimatedCostUsd=0.0,
        ),
    )
    summary = verify_agent_results([unverified_result], [])
    assert summary.rejected_count == 1
    assert unverified_result.findings[0].requiresHumanReview is True


def test_retrieval_enforces_tenant_and_project_scope():
    docs = [
        AuthorizedDocumentInput(
            documentId="d1",
            documentVersionId="v1",
            name="Spec.pdf",
            documentType="TECHNICAL_SPECIFICATION",
            extractedText="480V 4000A switchgear specification",
        )
    ]
    retriever = ScopedKeywordRetriever(docs, organization_id="org-A", project_id="proj-A")
    assert len(retriever.search("org-A", "proj-A", "480V switchgear")) == 1
    assert len(retriever.search("org-B", "proj-A", "480V switchgear")) == 0
    assert len(retriever.search("org-A", "proj-B", "480V switchgear")) == 0


def test_token_budget_tracker_enforces_ceilings():
    tracker = TokenBudgetTracker(max_tokens=100, max_cost_usd=0.05)
    tracker.record(LLMUsage(provider="mock", model="m", input_tokens=40, output_tokens=40, estimated_cost_usd=0.02))
    with pytest.raises(BudgetExceededError):
        tracker.record(LLMUsage(provider="mock", model="m", input_tokens=30, output_tokens=0, estimated_cost_usd=0.01))
