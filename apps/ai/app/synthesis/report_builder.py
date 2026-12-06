from decimal import Decimal
from typing import Any
from app.domain.contracts import AgentResult
from app.domain.enums import AgentType, AssessmentType
from app.verification.verifier import VerificationSummary


def compute_weighted_bid_scores(
    bids: list[dict[str, Any]],
    evaluation_criteria: dict[str, Decimal | float | str],
) -> list[dict[str, Any]]:
    weights = {k: Decimal(str(v)) for k, v in evaluation_criteria.items()}
    total_weight = sum(weights.values(), Decimal("0"))
    if total_weight != Decimal("1"):
        raise ValueError(f"Evaluation criteria weights must sum to 1.0, got {total_weight}")

    scored: list[dict[str, Any]] = []
    for bid in bids:
        is_incomplete = bool(bid.get("isIncomplete", False))
        has_critical_non_compliance = bool(bid.get("hasCriticalNonCompliance", False))
        raw_total = Decimal("0")
        for key, weight in weights.items():
            val = Decimal(str(bid.get("scores", {}).get(key, 0)))
            raw_total += val * weight

        capped = is_incomplete or has_critical_non_compliance
        final_score = min(raw_total, Decimal("49.99")) if capped else raw_total
        scored.append(
            {
                "vendorId": bid.get("vendorId"),
                "rawScore": str(raw_total.quantize(Decimal("0.01"))),
                "finalScore": str(final_score.quantize(Decimal("0.01"))),
                "capped": capped,
                "capReason": (
                    "Incomplete bid or critical non-compliance" if capped else None
                ),
            }
        )
    scored.sort(key=lambda x: Decimal(x["finalScore"]), reverse=True)
    return scored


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
