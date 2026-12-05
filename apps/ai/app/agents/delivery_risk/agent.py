from datetime import datetime, timedelta, timezone
import time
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


class DeliveryRiskAgent(SpecialistAgent):
    """
    Deterministic schedule and lead-time risk analyzer.
    Never invents lead times when none are stated.
    """

    agent_type = AgentType.DELIVERY_RISK
    agent_version = "1.0.0"
    prompt_version = "delivery-risk-v1"

    async def execute(self, task: PlannedTask, ctx: AgentExecutionContext) -> AgentResult:
        start = time.perf_counter()
        findings: list[Finding] = []
        unknowns: list[str] = []

        req_date_raw = ctx.package_context.get("requiredOnSiteDate")
        req_date: datetime | None = None
        if isinstance(req_date_raw, str) and req_date_raw:
            req_date = datetime.fromisoformat(req_date_raw.replace("Z", "+00:00"))

        doc_by_vendor = {
            d.vendorId: d for d in ctx.documents if d.vendorId and d.documentType in ("BID_SUBMISSION", "SCHEDULE")
        }

        now = datetime.now(timezone.utc)
        for idx, bid in enumerate(ctx.bids, start=1):
            vendor_id = str(bid.get("vendorId", ""))
            lead_weeks = bid.get("leadTimeWeeks")
            vdoc = doc_by_vendor.get(vendor_id)
            ev_refs = (
                [
                    EvidenceReference(
                        documentId=vdoc.documentId,
                        documentVersionId=vdoc.documentVersionId,
                        page=None,
                        section="Delivery Schedule",
                        excerpt=f"Stated lead time: {lead_weeks} weeks" if lead_weeks else "Lead time not stated in bid record.",
                        sourceType=EvidenceSourceType.USER_PROVIDED,  # from the bid form
                    )
                ]
                if vdoc
                else []
            )

            if lead_weeks is None:
                msg = f"Vendor {vendor_id}: Lead time is not stated."
                unknowns.append(msg)
                findings.append(
                    Finding(
                        findingId=f"deliv-risk-{idx:03d}",
                        category=FindingCategory.DELIVERY_RISK,
                        subject=f"Missing lead time — Vendor {vendor_id}",
                        claim=msg,
                        assessment=AssessmentType.UNKNOWN,
                        severity=SeverityType.HIGH,
                        confidence=0.6,
                        evidence=ev_refs,
                        limitations=["Cannot verify schedule compliance without stated lead time."],
                        isInference=False,
                        requiresHumanReview=True,
                    )
                )
                continue

            if req_date is not None:
                projected_delivery = now + timedelta(weeks=int(lead_weeks))
                buffer_days = (req_date - projected_delivery).days
                if buffer_days < 0:
                    assessment = AssessmentType.NON_COMPLIANT
                    severity = SeverityType.CRITICAL
                    claim = f"Vendor {vendor_id}: {lead_weeks}-week lead time misses required-on-site date by {abs(buffer_days)} days."
                elif buffer_days < 14:
                    assessment = AssessmentType.PARTIALLY_COMPLIANT
                    severity = SeverityType.HIGH
                    claim = f"Vendor {vendor_id}: {lead_weeks}-week lead time leaves tight {buffer_days}-day buffer before required-on-site date."
                else:
                    assessment = AssessmentType.COMPLIANT
                    severity = SeverityType.INFO
                    claim = f"Vendor {vendor_id}: {lead_weeks}-week lead time meets required-on-site date with {buffer_days}-day buffer."
            else:
                assessment = AssessmentType.PARTIALLY_COMPLIANT
                severity = SeverityType.MEDIUM
                claim = f"Vendor {vendor_id}: Stated lead time is {lead_weeks} weeks; package requiredOnSiteDate is not set."

            findings.append(
                Finding(
                    findingId=f"deliv-risk-{idx:03d}",
                    category=FindingCategory.DELIVERY_RISK,
                    subject=f"Delivery schedule — Vendor {vendor_id}",
                    claim=claim,
                    assessment=assessment,
                    severity=severity,
                    confidence=0.92 if ev_refs else 0.75,
                    evidence=ev_refs,
                    isInference=False,
                    requiresHumanReview=severity in (SeverityType.HIGH, SeverityType.CRITICAL),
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
            status=AgentStatus.SUCCEEDED if findings else AgentStatus.NEEDS_INPUT,
            summary=f"Evaluated delivery risk for {len(ctx.bids)} bid(s).",
            findings=findings,
            warnings=[],
            unknowns=unknowns,
            requiresHumanReview=any(f.requiresHumanReview for f in findings) or bool(unknowns),
            executionMetadata=ExecutionMetadata(
                provider="deterministic",
                model="schedule-calc-v1",
                promptVersion=self.prompt_version,
                durationMs=duration_ms,
                inputTokens=0,
                outputTokens=0,
                estimatedCostUsd=0.0,
            ),
        )
