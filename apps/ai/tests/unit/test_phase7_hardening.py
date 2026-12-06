import pytest

from app.domain.contracts import AuthorizedDocumentInput, ObjectiveExecutionRequest
from app.orchestration.graph import run_objective_workflow


@pytest.mark.asyncio
async def test_evaluation_harness_switchgear_and_unseen_chiller():
    switchgear_req = ObjectiveExecutionRequest(
        executionId="eval-sg-1",
        correlationId="corr-eval-1",
        organizationId="org-eval",
        projectId="proj-eval",
        packageId="pkg-sg",
        objectiveId="obj-sg",
        rawRequest="Compare bids and verify compliance for 480V switchgear.",
        authorizedDocuments=[
            AuthorizedDocumentInput(
                documentId="doc-sg-spec",
                documentVersionId="doc-sg-spec-v1",
                documentType="TECHNICAL_SPECIFICATION",
                name="Spec.pdf",
                pages=[{"page": 1, "text": "480 V, 50 Hz, 3200 A, 65 kA, NEMA 1, IP42."}],
            ),
            AuthorizedDocumentInput(
                documentId="doc-sg-bid",
                documentVersionId="doc-sg-bid-v1",
                documentType="BID_SUBMISSION",
                name="Bid.pdf",
                pages=[{"page": 1, "text": "Base price: INR 45,00,000. Lead time: 6 weeks. 480 V, 50 Hz, 3200 A, 65 kA."}],
            ),
        ],
        bids=[],
    )
    sg_state = await run_objective_workflow(switchgear_req)
    assert sg_state["verification_summary"]["rejectedCount"] == 0

    chiller_req = ObjectiveExecutionRequest(
        executionId="eval-ch-1",
        correlationId="corr-eval-2",
        organizationId="org-eval",
        projectId="proj-eval",
        packageId="pkg-ch",
        objectiveId="obj-ch",
        rawRequest="Verify compliance for 1750 kW centrifugal chiller.",
        authorizedDocuments=[
            AuthorizedDocumentInput(
                documentId="doc-ch-spec",
                documentVersionId="doc-ch-spec-v1",
                documentType="TECHNICAL_SPECIFICATION",
                name="Chiller_Spec.pdf",
                pages=[{"page": 1, "text": "Cooling capacity: 1750 kW."}],
            ),
            AuthorizedDocumentInput(
                documentId="doc-ch-bid",
                documentVersionId="doc-ch-bid-v1",
                documentType="BID_SUBMISSION",
                name="Chiller_Bid.pdf",
                pages=[{"page": 1, "text": "Base price: USD 120,000. Lead time: 10 weeks. Cooling capacity: 1.7 MW."}],
            ),
        ],
        bids=[],
    )
    ch_state = await run_objective_workflow(chiller_req)
    assert ch_state["verification_summary"]["rejectedCount"] == 0
