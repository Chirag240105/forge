from app.domain.contracts import AgentResult
from app.domain.enums import AgentType, AssessmentType
from app.verification.verifier import VerificationSummary


def build_synthesis(
    raw_request: str,
    results: list[AgentResult],
    verification: VerificationSummary,
) -> dict:
    """
    Synthesizes verified specialist outputs into a structured recommendation.
    Never autonomously approves an award or purchase order.
    """
    bid_comparison: list[dict] = []
    compliance_matrix: list[dict] = []
    warnings: list[str] = []
    unknowns: list[str] = []
    non_compliant_items: list[str] = []

    for res in results:
        warnings.extend(res.warnings)
        unknowns.extend(res.unknowns)
        if res.agentId == AgentType.BID_ANALYSIS:
            bid_comparison = res.structuredData.get("bidComparison", [])
        elif res.agentId == AgentType.SPECIFICATION_COMPLIANCE:
            compliance_matrix = res.structuredData.get("complianceMatrix", [])
        for f in res.findings:
            if f.assessment == AssessmentType.NON_COMPLIANT:
                non_compliant_items.append(f"{f.subject}: {f.claim}")

    executive_summary = (
        f"Evaluated objective '{raw_request}' across {len(results)} specialist agent(s). "
        f"Verified {verification.verified_count} evidence-backed finding(s); "
        f"{verification.needs_human_review_count} item(s) require human review."
    )

    recommendation = (
        "Recommendation-first posture: Review commercial exclusions and technical non-compliance "
        "flags before selecting a supplier. Human approval is required prior to award."
    )

    return {
        "executiveSummary": executive_summary,
        "bidComparison": bid_comparison,
        "complianceMatrix": compliance_matrix,
        "nonCompliantItems": non_compliant_items,
        "warnings": sorted(set(warnings)),
        "unknowns": sorted(set(unknowns)),
        "conflicts": verification.conflicts,
        "recommendation": recommendation,
        "requiresHumanApproval": True,
    }
