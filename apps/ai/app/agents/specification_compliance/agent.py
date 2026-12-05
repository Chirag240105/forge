import re
import time
from app.agents.base import AgentExecutionContext, SpecialistAgent
from app.domain.contracts import (
    AgentResult,
    AuthorizedDocumentInput,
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


def normalize_amperage(raw: str) -> float | None:
    """Deterministic unit normalization to Amperes (A)."""
    m = re.search(r"(\d+(?:\.\d+)?)\s*(kA|A)\b", raw, re.IGNORECASE)
    if not m:
        return None
    val = float(m.group(1))
    unit = m.group(2).lower()
    return val * 1000.0 if unit == "ka" else val


def normalize_voltage_volts(raw: str) -> float | None:
    """Deterministic unit normalization to Volts (V)."""
    m = re.search(r"(\d+(?:\.\d+)?)\s*(kV|V)\b", raw, re.IGNORECASE)
    if not m:
        return None
    val = float(m.group(1))
    unit = m.group(2).lower()
    return val * 1000.0 if unit == "kv" else val


def _doc_text(doc: AuthorizedDocumentInput) -> str:
    return doc.extractedText or "\n".join(str(p.get("text", "")) for p in doc.pages)


def _find_line_with_pattern(doc: AuthorizedDocumentInput, pattern: re.Pattern[str]) -> tuple[int, str, str] | None:
    pages = doc.pages if doc.pages else [{"page": 1, "section": doc.name, "text": doc.extractedText or ""}]
    for p in pages:
        text = str(p.get("text", ""))
        for line in text.splitlines():
            if pattern.search(line):
                return int(p.get("page", 1)), str(p.get("section") or doc.name), line.strip()[:300]
    return None


class SpecificationComplianceAgent(SpecialistAgent):
    """
    Compares offered technical values from vendor documents against the project
    specification. Every finding cites both the spec source and the vendor source.
    Missing values are explicitly marked UNKNOWN, never COMPLIANT.
    """

    agent_type = AgentType.SPECIFICATION_COMPLIANCE
    agent_version = "1.0.0"
    prompt_version = "spec-compliance-v1"

    async def execute(self, task: PlannedTask, ctx: AgentExecutionContext) -> AgentResult:
        start = time.perf_counter()
        findings: list[Finding] = []
        warnings: list[str] = []
        unknowns: list[str] = []
        matrix: list[dict] = []

        spec_docs = [d for d in ctx.documents if d.documentType == "TECHNICAL_SPECIFICATION"]
        vendor_docs = [
            d for d in ctx.documents if d.documentType in ("BID_SUBMISSION", "DATASHEET") and d.vendorId
        ]

        if not spec_docs:
            unknowns.append("No TECHNICAL_SPECIFICATION document found in project context.")
        if not vendor_docs:
            unknowns.append("No vendor BID_SUBMISSION or DATASHEET documents found.")

        if not spec_docs or not vendor_docs:
            return AgentResult(
                schemaVersion="1.0",
                taskId=task.taskKey,
                objectiveId=ctx.objective_id,
                projectId=ctx.project_id,
                packageId=ctx.package_id,
                agentId=self.agent_type,
                agentVersion=self.agent_version,
                status=AgentStatus.NEEDS_INPUT,
                summary="Insufficient specification or vendor technical documents for compliance evaluation.",
                findings=[],
                structuredData={"complianceMatrix": []},
                warnings=warnings,
                unknowns=unknowns,
                requiresHumanReview=True,
                executionMetadata=ExecutionMetadata(
                    provider="deterministic",
                    model="unit-compliance-v1",
                    promptVersion=self.prompt_version,
                    durationMs=int((time.perf_counter() - start) * 1000),
                    inputTokens=0,
                    outputTokens=0,
                    estimatedCostUsd=0.0,
                ),
            )

        spec_doc = spec_docs[0]
        checks = [
            ("Busbar Continuous Current", re.compile(r"(busbar|continuous\s+current|main\s+bus).*?(\d+(?:\.\d+)?\s*(?:kA|A))", re.IGNORECASE), normalize_amperage),
            ("Short-Circuit Withstand", re.compile(r"(short[- ]circuit|withstand|icw|kaic).*?(\d+(?:\.\d+)?\s*(?:kA|A))", re.IGNORECASE), normalize_amperage),
            ("Rated Voltage", re.compile(r"(rated\s+voltage|system\s+voltage|480V|11\s*kV).*?(\d+(?:\.\d+)?\s*(?:kV|V))", re.IGNORECASE), normalize_voltage_volts),
        ]

        finding_idx = 0
        for req_name, pattern, normalizer in checks:
            spec_match = _find_line_with_pattern(spec_doc, pattern)
            if not spec_match:
                continue
            spec_page, spec_section, spec_excerpt = spec_match
            req_val = normalizer(spec_excerpt)
            if req_val is None:
                continue

            for vdoc in vendor_docs:
                finding_idx += 1
                v_match = _find_line_with_pattern(vdoc, pattern)
                spec_ev = EvidenceReference(
                    documentId=spec_doc.documentId,
                    documentVersionId=spec_doc.documentVersionId,
                    page=spec_page,
                    section=spec_section,
                    excerpt=spec_excerpt,
                    sourceType=EvidenceSourceType.DIRECT,
                )

                if not v_match:
                    assessment = AssessmentType.UNKNOWN
                    severity = SeverityType.MEDIUM
                    claim = f"Vendor {vdoc.vendorId}: '{req_name}' not stated in '{vdoc.name}' (required >= {req_val:g})."
                    ev_list = [spec_ev]
                    unknowns.append(claim)
                else:
                    v_page, v_section, v_excerpt = v_match
                    v_val = normalizer(v_excerpt)
                    v_ev = EvidenceReference(
                        documentId=vdoc.documentId,
                        documentVersionId=vdoc.documentVersionId,
                        page=v_page,
                        section=v_section,
                        excerpt=v_excerpt,
                        sourceType=EvidenceSourceType.DIRECT,
                    )
                    ev_list = [spec_ev, v_ev]
                    if v_val is None:
                        assessment = AssessmentType.UNKNOWN
                        severity = SeverityType.MEDIUM
                        claim = f"Vendor {vdoc.vendorId}: Could not parse numeric value for '{req_name}'."
                    elif req_name == "Rated Voltage":
                        compliant = abs(v_val - req_val) < 1.0
                        assessment = AssessmentType.COMPLIANT if compliant else AssessmentType.NON_COMPLIANT
                        severity = SeverityType.INFO if compliant else SeverityType.CRITICAL
                        claim = f"Vendor {vdoc.vendorId}: {req_name} offered {v_val:g}V vs required {req_val:g}V."
                    else:
                        compliant = v_val >= req_val
                        assessment = AssessmentType.COMPLIANT if compliant else AssessmentType.NON_COMPLIANT
                        severity = SeverityType.INFO if compliant else SeverityType.HIGH
                        claim = f"Vendor {vdoc.vendorId}: {req_name} offered {v_val:g}A vs required >= {req_val:g}A."

                matrix.append(
                    {
                        "requirement": req_name,
                        "vendorId": vdoc.vendorId,
                        "requiredNormalized": req_val,
                        "assessment": assessment.value,
                    }
                )
                findings.append(
                    Finding(
                        findingId=f"spec-comp-{finding_idx:03d}",
                        category=FindingCategory.TECHNICAL_COMPLIANCE,
                        subject=f"{req_name} — Vendor {vdoc.vendorId}",
                        claim=claim,
                        assessment=assessment,
                        severity=severity,
                        confidence=0.95 if assessment != AssessmentType.UNKNOWN else 0.5,
                        evidence=ev_list,
                        limitations=[] if assessment != AssessmentType.UNKNOWN else ["Missing or unparseable vendor technical value."],
                        isInference=False,
                        requiresHumanReview=assessment != AssessmentType.COMPLIANT,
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
            summary=f"Evaluated {len(matrix)} technical compliance check(s) across {len(vendor_docs)} vendor document(s).",
            findings=findings,
            structuredData={"complianceMatrix": matrix},
            warnings=warnings,
            unknowns=unknowns,
            requiresHumanReview=any(f.requiresHumanReview for f in findings),
            executionMetadata=ExecutionMetadata(
                provider="deterministic",
                model="unit-compliance-v1",
                promptVersion=self.prompt_version,
                durationMs=duration_ms,
                inputTokens=0,
                outputTokens=0,
                estimatedCostUsd=0.0,
            ),
        )
