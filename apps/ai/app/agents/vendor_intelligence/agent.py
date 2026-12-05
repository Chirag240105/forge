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


class VendorIntelligenceAgent(SpecialistAgent):
    """
    Assesses vendor qualification evidence from authorized documents only.
    Never fabricates certifications, financial records, or project history.
    """

    agent_type = AgentType.VENDOR_INTELLIGENCE
    agent_version = "1.0.0"
    prompt_version = "vendor-intel-v1"

    async def execute(self, task: PlannedTask, ctx: AgentExecutionContext) -> AgentResult:
        start = time.perf_counter()
        findings: list[Finding] = []
        unknowns: list[str] = []

        vendor_ids = sorted({str(b.get("vendorId")) for b in ctx.bids if b.get("vendorId")})
        cert_docs = [d for d in ctx.documents if d.documentType == "CERTIFICATE" and d.vendorId]
        cert_by_vendor = {d.vendorId: d for d in cert_docs}

        for idx, vid in enumerate(vendor_ids, start=1):
            cdoc = cert_by_vendor.get(vid)
            if cdoc:
                findings.append(
                    Finding(
                        findingId=f"vendor-qual-{idx:03d}",
                        category=FindingCategory.VENDOR_QUALIFICATION,
                        subject=f"Qualification evidence — Vendor {vid}",
                        claim=f"Qualification/certificate document '{cdoc.name}' is on file.",
                        assessment=AssessmentType.COMPLIANT,
                        severity=SeverityType.INFO,
                        confidence=0.9,
                        evidence=[
                            EvidenceReference(
                                documentId=cdoc.documentId,
                                documentVersionId=cdoc.documentVersionId,
                                page=1,
                                section=cdoc.name,
                                excerpt=(cdoc.extractedText or cdoc.name)[:250],
                                sourceType=EvidenceSourceType.DIRECT,
                            )
                        ],
                        isInference=False,
                        requiresHumanReview=False,
                    )
                )
            else:
                msg = f"No independent qualification certificate on file for Vendor {vid}."
                unknowns.append(msg)
                findings.append(
                    Finding(
                        findingId=f"vendor-qual-{idx:03d}",
                        category=FindingCategory.VENDOR_QUALIFICATION,
                        subject=f"Missing qualification evidence — Vendor {vid}",
                        claim=msg,
                        assessment=AssessmentType.UNKNOWN,
                        severity=SeverityType.MEDIUM,
                        confidence=0.5,
                        evidence=[],
                        limitations=["No CERTIFICATE document provided; external credit/history not queried."],
                        isInference=False,
                        requiresHumanReview=True,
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
            summary=f"Assessed qualification evidence for {len(vendor_ids)} vendor(s).",
            findings=findings,
            warnings=[],
            unknowns=unknowns,
            requiresHumanReview=bool(unknowns),
            executionMetadata=ExecutionMetadata(
                provider="deterministic",
                model="vendor-audit-v1",
                promptVersion=self.prompt_version,
                durationMs=duration_ms,
                inputTokens=0,
                outputTokens=0,
                estimatedCostUsd=0.0,
            ),
        )
