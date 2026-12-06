from app.domain.contracts import (
    AgentResult,
    AuthorizedDocumentInput,
    EvidenceReference,
    ExecutionMetadata,
    Finding,
)
from app.domain.enums import (
    AgentStatus,
    AgentType,
    AssessmentType,
    EvidenceSourceType,
    FindingCategory,
    SeverityType,
)
from app.orchestration.graph import _route_after_verify
from app.verification.verifier import verify_agent_results


def test_verifier_catches_fabricated_evidence_and_flags_rejection():
    doc = AuthorizedDocumentInput(
        documentId="doc-real-1",
        documentVersionId="doc-real-1-v1",
        documentType="TECHNICAL_SPECIFICATION",
        name="Spec.pdf",
        pages=[{"page": 1, "text": "Short-circuit withstand: 65 kA minimum."}],
    )
    bad_result = AgentResult(
        taskId="check-spec-compliance",
        objectiveId="obj-1",
        projectId="proj-1",
        packageId="pkg-1",
        agentType=AgentType.SPECIFICATION_COMPLIANCE,
        status=AgentStatus.SUCCEEDED,
        summary="Checked spec",
        findings=[
            Finding(
                findingId="f-bad-1",
                category=FindingCategory.TECHNICAL_COMPLIANCE,
                subject="Short-circuit",
                claim="Vendor offers 65 kA",
                assessment=AssessmentType.COMPLIANT,
                severity=SeverityType.INFO,
                confidence=0.95,
                requiresHumanReview=False,
                evidence=[
                    EvidenceReference(
                        documentId="doc-nonexistent",
                        documentVersionId="v99",
                        page=1,
                        excerpt="Fabricated quote 65 kA",
                        sourceType=EvidenceSourceType.DIRECT,
                    )
                ],
            )
        ],
        warnings=[],
        unknowns=[],
        structuredData={},
        executionMetadata=ExecutionMetadata(
            provider="mock",
            model="mock",
            promptVersion="v1",
            durationMs=10,
            inputTokens=0,
            outputTokens=0,
            estimatedCostUsd=0.0,
        ),
    )
    summary = verify_agent_results([bad_result], [doc])
    assert summary.rejected_count >= 1


def test_route_after_verify_retries_once_then_escalates():
    retry_state = {
        "verification_summary": {"rejectedCount": 1},
        "replan_count": 1,
        "errors": ["Verification rejected 1 finding(s) on attempt 1; retrying."],
    }
    assert _route_after_verify(retry_state) == "execute_agents"

    escalate_state = {
        "verification_summary": {"rejectedCount": 1},
        "replan_count": 2,
        "errors": ["Verification rejected 1 finding(s) on attempt 2; retrying."],
    }
    assert _route_after_verify(escalate_state) == "synthesize"
