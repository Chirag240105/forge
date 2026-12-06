from fastapi.testclient import TestClient

from app.config.settings import get_settings
from app.domain.contracts import AuthorizedDocumentInput, ObjectiveExecutionRequest
from app.main import app


def test_resume_endpoint_requires_token_and_resumes_without_duplicating_findings():
    client = TestClient(app)
    token = get_settings().INTERNAL_SERVICE_SECRET

    unauth = client.post("/internal/v1/objective-executions/exec-dur-1/resume")
    assert unauth.status_code == 401

    req = ObjectiveExecutionRequest(
        executionId="exec-dur-1",
        correlationId="corr-dur-1",
        organizationId="org-1",
        projectId="proj-1",
        packageId="pkg-1",
        objectiveId="obj-1",
        rawRequest="Compare bids for 480V switchgear.",
        authorizedDocuments=[
            AuthorizedDocumentInput(
                documentId="doc-dur-1",
                documentVersionId="doc-dur-1-v1",
                documentType="BID_SUBMISSION",
                name="Bid.pdf",
                pages=[{"page": 1, "text": "Base price: INR 100000. Lead time: 4 weeks."}],
            )
        ],
        bids=[],
    )
    first = client.post(
        "/internal/v1/objective-executions",
        json=req.model_dump(),
        headers={"x-internal-token": token},
    )
    assert first.status_code == 200
    first_count = len(first.json()["agentResults"])

    resumed = client.post(
        "/internal/v1/objective-executions/exec-dur-1/resume",
        headers={"x-internal-token": token},
    )
    assert resumed.status_code == 200
    assert len(resumed.json()["agentResults"]) == first_count
    assert resumed.json()["status"] == first.json()["status"]
