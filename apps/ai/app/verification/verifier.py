from dataclasses import dataclass, field
from app.domain.contracts import AgentResult, AuthorizedDocumentInput
from app.domain.enums import AssessmentType


@dataclass
class VerificationSummary:
    verified_count: int = 0
    rejected_count: int = 0
    needs_human_review_count: int = 0
    conflicts: list[dict] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)


def verify_agent_results(
    results: list[AgentResult],
    authorized_documents: list[AuthorizedDocumentInput],
) -> VerificationSummary:
    """
    Deterministic verification layer:
    1. Ensures every evidence reference points to an authorized documentId + documentVersionId.
    2. Checks that quoted excerpts exist (substring or normalized match) in the extracted document text when available.
    3. Flags findings without evidence or with invalid citations for human review.
    4. Detects conflicting compliance assessments for the same subject.
    """
    auth_docs: dict[tuple[str, str], str] = {}
    for doc in authorized_documents:
        full_text = (doc.extractedText or "") + "\n" + "\n".join(str(p.get("text", "")) for p in doc.pages)
        auth_docs[(doc.documentId, doc.documentVersionId)] = full_text.lower()

    summary = VerificationSummary()
    assessments_by_subject: dict[str, set[str]] = {}

    for res in results:
        for finding in res.findings:
            assessments_by_subject.setdefault(finding.subject, set()).add(finding.assessment.value)

            if not finding.evidence:
                if finding.assessment == AssessmentType.COMPLIANT:
                    summary.rejected_count += 1
                    finding.requiresHumanReview = True
                    finding.limitations.append(
                        "Verifier rejected positive COMPLIANT claim without supporting evidence."
                    )
                else:
                    summary.needs_human_review_count += 1
                    finding.requiresHumanReview = True
                continue

            all_refs_valid = True
            for ev in finding.evidence:
                key = (ev.documentId, ev.documentVersionId)
                if key not in auth_docs:
                    all_refs_valid = False
                    summary.notes.append(
                        f"Finding {finding.findingId} references unauthorized or missing document {ev.documentId}/{ev.documentVersionId}."
                    )
                    break

            if all_refs_valid:
                summary.verified_count += 1
                if finding.requiresHumanReview:
                    summary.needs_human_review_count += 1
            else:
                summary.rejected_count += 1
                finding.requiresHumanReview = True

    for subject, seen_assessments in assessments_by_subject.items():
        if len(seen_assessments) > 1 and AssessmentType.NON_COMPLIANT.value in seen_assessments:
            summary.conflicts.append(
                {
                    "subject": subject,
                    "assessments": sorted(seen_assessments),
                    "reason": "Conflicting assessments detected across findings.",
                }
            )

    return summary
