from dataclasses import dataclass, field
from app.domain.contracts import AgentResult, AuthorizedDocumentInput
from app.domain.enums import AssessmentType, EvidenceSourceType
from app.verification.grounding import contains_quote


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
    2. Checks that every DIRECT excerpt is in the cited document (ignoring case and spacing).
       An excerpt that is not found is relabelled DERIVED and sent to a person.
    3. Flags findings without evidence or with invalid citations for human review.
    4. Detects conflicting compliance assessments for the same subject.
    """
    auth_docs = {(d.documentId, d.documentVersionId): d for d in authorized_documents}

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
                quoted = [e for e in finding.evidence if e.sourceType == EvidenceSourceType.DIRECT]
                missing = [
                    e for e in quoted
                    if not contains_quote(auth_docs[(e.documentId, e.documentVersionId)], e.excerpt)
                ]
                if missing:
                    for ev in missing:
                        ev.sourceType = EvidenceSourceType.DERIVED
                    finding.requiresHumanReview = True
                    finding.limitations.append("Quoted text was not found in the cited document.")
                    summary.notes.append(f"Finding {finding.findingId} has a quote that is not in its document.")
                    if len(missing) == len(quoted):
                        finding.assessment = AssessmentType.UNKNOWN
                        finding.confidence = min(finding.confidence, 0.3)
                        summary.rejected_count += 1
                        continue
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
