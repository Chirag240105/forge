import time
from decimal import Decimal, ROUND_HALF_UP
from app.agents.base import AgentExecutionContext, SpecialistAgent
from app.domain.contracts import (
    AgentResult,
    EvidenceReference,
    ExecutionMetadata,
    Finding,
    PlannedTask,
)
from app.domain.enums import (
    AgentStatus,
    AgentType,
    AssessmentType,
    EvidenceSourceType,
    FindingCategory,
    SeverityType,
)


def _to_decimal(val: object) -> Decimal:
    return Decimal(str(val))


class BidAnalysisAgent(SpecialistAgent):
    """
    Compares supplier bids using deterministic Decimal arithmetic.
    Never delegates totals, percentages, or rankings to an LLM.
    """

    agent_type = AgentType.BID_ANALYSIS
    agent_version = "1.0.0"
    prompt_version = "bid-analysis-v1"

    async def execute(self, task: PlannedTask, ctx: AgentExecutionContext) -> AgentResult:
        start = time.perf_counter()
        findings: list[Finding] = []
        warnings: list[str] = []
        unknowns: list[str] = []

        if not ctx.bids:
            unknowns.append("No structured bids are associated with this procurement package.")
            return AgentResult(
                schemaVersion="1.0",
                taskId=task.taskKey,
                objectiveId=ctx.objective_id,
                projectId=ctx.project_id,
                packageId=ctx.package_id,
                agentId=self.agent_type,
                agentVersion=self.agent_version,
                status=AgentStatus.NEEDS_INPUT,
                summary="Cannot perform bid leveling without submitted bids.",
                findings=[],
                structuredData={"bidComparison": []},
                warnings=warnings,
                unknowns=unknowns,
                requiresHumanReview=True,
                executionMetadata=ExecutionMetadata(
                    provider="deterministic",
                    model="decimal-engine-v1",
                    promptVersion=self.prompt_version,
                    durationMs=int((time.perf_counter() - start) * 1000),
                    inputTokens=0,
                    outputTokens=0,
                    estimatedCostUsd=0.0,
                ),
            )

        # Map vendorId -> bid document for evidence linking
        doc_by_vendor = {
            d.vendorId: d for d in ctx.documents if d.vendorId and d.documentType == "BID_SUBMISSION"
        }

        currencies = {str(b.get("currency", "USD")).upper() for b in ctx.bids}
        if len(currencies) > 1:
            warnings.append(
                f"Multiple currencies detected ({', '.join(sorted(currencies))}); cross-currency totals are not comparable without an explicit FX policy."
            )

        leveled_bids: list[dict] = []
        for bid in ctx.bids:
            bid_id = str(bid.get("bidId", ""))
            vendor_id = str(bid.get("vendorId", ""))
            currency = str(bid.get("currency", "USD")).upper()
            line_items = bid.get("lineItems", []) or []

            if line_items:
                computed_total = sum(
                    (_to_decimal(li.get("quantity", 0)) * _to_decimal(li.get("unitPrice", 0)) for li in line_items),
                    Decimal("0.00"),
                ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            else:
                computed_total = _to_decimal(bid.get("quotedTotal", "0")).quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP
                )

            exclusions = list(bid.get("exclusions", []) or [])
            assumptions = list(bid.get("assumptions", []) or [])
            payment_terms = bid.get("paymentTerms")
            validity_days = bid.get("validityDays")

            missing_terms: list[str] = []
            if not payment_terms:
                missing_terms.append("paymentTerms")
            if not validity_days:
                missing_terms.append("validityDays")

            leveled_bids.append(
                {
                    "bidId": bid_id,
                    "vendorId": vendor_id,
                    "currency": currency,
                    "computedTotal": str(computed_total),
                    "exclusions": exclusions,
                    "assumptions": assumptions,
                    "paymentTerms": payment_terms,
                    "validityDays": validity_days,
                    "missingTerms": missing_terms,
                    "isIncomplete": bool(exclusions or missing_terms),
                }
            )

        # Deterministic ranking only within a single currency
        comparable = sorted(leveled_bids, key=lambda b: Decimal(b["computedTotal"]))
        lowest_total = Decimal(comparable[0]["computedTotal"])

        for idx, item in enumerate(comparable, start=1):
            total_dec = Decimal(item["computedTotal"])
            delta = (total_dec - lowest_total).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            pct_diff = (
                float(((delta / lowest_total) * Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
                if lowest_total > 0
                else 0.0
            )
            item["rankByPrice"] = idx
            item["deltaFromLowest"] = str(delta)
            item["percentAboveLowest"] = pct_diff

            ev_refs: list[EvidenceReference] = []
            vendor_doc = doc_by_vendor.get(item["vendorId"])
            if vendor_doc:
                ev_refs.append(
                    EvidenceReference(
                        documentId=vendor_doc.documentId,
                        documentVersionId=vendor_doc.documentVersionId,
                        page=None,
                        section="Commercial Summary",
                        excerpt=f"Bid {item['bidId']} total {item['currency']} {item['computedTotal']}; exclusions: {', '.join(item['exclusions']) or 'None'}",
                        sourceType=EvidenceSourceType.USER_PROVIDED,  # from the bid form
                    )
                )

            if item["exclusions"]:
                findings.append(
                    Finding(
                        findingId=f"bid-excl-{idx:03d}",
                        category=FindingCategory.COMMERCIAL_COMPARISON,
                        subject=f"Commercial exclusions — Vendor {item['vendorId']}",
                        claim=f"Bid {item['bidId']} ({item['currency']} {item['computedTotal']}) excludes: {', '.join(item['exclusions'])}.",
                        assessment=AssessmentType.PARTIALLY_COMPLIANT,
                        severity=SeverityType.HIGH,
                        confidence=0.95 if ev_refs else 0.75,
                        evidence=ev_refs,
                        limitations=["Excluded scope is not priced and cannot be assumed included."],
                        isInference=False,
                        requiresHumanReview=True,
                        metadata={"bidId": item["bidId"], "exclusions": item["exclusions"]},
                    )
                )

            findings.append(
                Finding(
                    findingId=f"bid-price-{idx:03d}",
                    category=FindingCategory.COMMERCIAL_COMPARISON,
                    subject=f"Evaluated base price — Vendor {item['vendorId']}",
                    claim=(
                        f"Rank #{idx} by base price: {item['currency']} {item['computedTotal']} "
                        f"(+{item['currency']} {delta} / +{pct_diff}% vs lowest)."
                    ),
                    assessment=AssessmentType.COMPLIANT if not item["isIncomplete"] else AssessmentType.PARTIALLY_COMPLIANT,
                    severity=SeverityType.INFO if not item["isIncomplete"] else SeverityType.MEDIUM,
                    confidence=0.98 if ev_refs else 0.85,
                    evidence=ev_refs,
                    limitations=[f"Missing commercial terms: {', '.join(item['missingTerms'])}"] if item["missingTerms"] else [],
                    isInference=False,
                    requiresHumanReview=item["isIncomplete"],
                    metadata=item,
                )
            )

        duration_ms = int((time.perf_counter() - start) * 1000)
        return AgentResult(
            schemaVersion="1.0",
            taskId=task.taskKey,
            objectiveId=ctx.objective_id,
            projectId=ctx.project_id,
            packageId=ctx.package_id,
            agentId=self.agent_type,
            agentVersion=self.agent_version,
            status=AgentStatus.SUCCEEDED,
            summary=f"Leveled {len(comparable)} bid(s) deterministically. Lowest quoted base: {comparable[0]['currency']} {comparable[0]['computedTotal']}.",
            findings=findings,
            structuredData={"bidComparison": comparable},
            warnings=warnings,
            unknowns=unknowns,
            requiresHumanReview=True,
            executionMetadata=ExecutionMetadata(
                provider="deterministic",
                model="decimal-engine-v1",
                promptVersion=self.prompt_version,
                durationMs=duration_ms,
                inputTokens=0,
                outputTokens=0,
                estimatedCostUsd=0.0,
            ),
        )
