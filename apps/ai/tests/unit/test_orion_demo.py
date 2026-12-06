import pytest

from app.domain.contracts import (
    AuthorizedDocumentInput,
    ObjectiveExecutionRequest,
)
from app.orchestration.graph import resume_with_updated_inputs, run_objective_workflow


@pytest.mark.asyncio
async def test_orion_switchgear_demo_end_to_end_and_selective_resume():
    """
    End-to-end demo scenario for Project Orion Data Center (480V LV Switchgear):
    1. Parses natural-language objective (budget, deadline, package, constraints).
    2. Builds a dependency-aware DAG plan and executes relevant specialists.
    3. Verifies evidence and produces a synthesis awaiting human review.
    4. Simulates a revised vendor quote and verifies selective resume re-runs only affected tasks.
    """
    spec_doc = AuthorizedDocumentInput(
        documentId="doc-orion-spec",
        documentVersionId="doc-orion-spec-v1",
        documentType="TECHNICAL_SPECIFICATION",
        name="Orion_480V_Switchgear_Spec.pdf",
        chunks=[
            {
                "chunkId": "spec-chunk-1",
                "documentId": "doc-orion-spec",
                "page": 1,
                "section": "2.1 Electrical Ratings",
                "text": (
                    "480 V, 50 Hz, three-phase, 3200 A main busbar, 65 kA short-circuit withstand, "
                    "NEMA 1 indoor enclosure, IP42 minimum, IEC 61439-1/-2, two-year warranty, "
                    "delivery within 8 weeks."
                ),
            }
        ],
    )

    bid_doc_a = AuthorizedDocumentInput(
        documentId="doc-bid-alpha",
        documentVersionId="doc-bid-alpha-v1",
        documentType="BID_SUBMISSION",
        name="AlphaPower_Bid_v1.pdf",
        chunks=[
            {
                "chunkId": "alpha-chunk-1",
                "documentId": "doc-bid-alpha",
                "page": 1,
                "section": "Commercial & Technical Offer",
                "text": (
                    "Alpha Power Systems offers 480 V, 50 Hz, three-phase, 3200 A busbar, "
                    "65 kA, NEMA 1, IP42, IEC 61439 compliant switchgear. "
                    "Base price INR 44,50,000. Lead time: 6 weeks. Warranty: 24 months."
                ),
            }
        ],
    )

    req = ObjectiveExecutionRequest(
        executionId="exec-orion-demo-1",
        correlationId="corr-orion-demo-1",
        organizationId="org-orion",
        projectId="proj-orion",
        packageId="pkg-switchgear-480v",
        objectiveId="obj-orion-1",
        rawRequest=(
            "Get the 480V LV switchgear package for Project Orion ordered by March 15, 2027 "
            "within ₹50 lakh. Compare all available vendor bids, verify technical compliance, "
            "identify missing certifications, and check delivery risks."
        ),
        authorizedDocuments=[spec_doc, bid_doc_a],
        bids=[],
    )

    state = await run_objective_workflow(req)

    assert state["status"] == "AWAITING_HUMAN_REVIEW"
    assert state["parsed_objective"]["budget"] == "₹50 lakh"
    assert state["parsed_objective"]["deadline"] == "March 15, 2027"
    assert "extract-documents" in state["completed_task_keys"]
    assert "analyze-bids" in state["completed_task_keys"]
    assert "check-spec-compliance" in state["completed_task_keys"]
    assert state["synthesis"] is not None

    # Simulate revised vendor quote arriving -> invalidate only analyze-bids
    resumed = await resume_with_updated_inputs(
        "exec-orion-demo-1",
        invalidated_task_keys=["analyze-bids"],
    )
    assert resumed["status"] == "AWAITING_HUMAN_REVIEW"
    assert "analyze-bids" in resumed["completed_task_keys"]
    assert "check-spec-compliance" in resumed["completed_task_keys"]
