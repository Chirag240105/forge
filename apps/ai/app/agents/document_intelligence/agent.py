import re
import time
from app.agents.base import AgentExecutionContext, SpecialistAgent
from app.core.security import sanitize_untrusted_document_text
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


def _extract_electrical_attributes(text: str) -> dict[str, str]:
    attrs: dict[str, str] = {}
    voltage = re.search(r"(\d+(?:\.\d+)?)\s*(kV|V)\b", text, re.IGNORECASE)
    if voltage:
        attrs["voltage"] = f"{voltage.group(1)} {voltage.group(2)}"
    current = re.search(r"(\d{3,5})\s*A\b", text)
    if current:
        attrs["rated_current_a"] = f"{current.group(1)} A"
    scc = re.search(r"(\d{2,3})\s*kA\b", text, re.IGNORECASE)
    if scc:
        attrs["short_circuit_ka"] = f"{scc.group(1)} kA"
    enclosure = re.search(r"\b(IP\d{2}|NEMA\s*\d+[A-Z]?)\b", text, re.IGNORECASE)
    if enclosure:
        attrs["enclosure"] = enclosure.group(1).upper()
    return attrs


class DocumentIntelligenceAgent(SpecialistAgent):
    agent_type = AgentType.DOCUMENT_INTELLIGENCE
    agent_version = "1.0.0"
    prompt_version = "doc-intel-v1"

    async def execute(self, task: PlannedTask, ctx: AgentExecutionContext) -> AgentResult:
        start = time.perf_counter()
        findings: list[Finding] = []
        warnings: list[str] = []
        unknowns: list[str] = []
        extracted_docs: list[dict] = []

        if not ctx.documents:
            unknowns.append("No authorized documents were provided for extraction.")

        for idx, doc in enumerate(ctx.documents, start=1):
            text = doc.extractedText or "\n".join(str(p.get("text", "")) for p in doc.pages)
            _, injection_flagged = sanitize_untrusted_document_text(text)
            if injection_flagged:
                warnings.append(
                    f"Potential prompt-injection pattern detected in document '{doc.name}'; content quarantined as untrusted data."
                )

            if not text.strip():
                unknowns.append(f"Document '{doc.name}' has no extracted text (OCR may be required).")
                continue

            attrs = _extract_electrical_attributes(text)
            first_page = int(doc.pages[0].get("page", 1)) if doc.pages else 1
            first_section = doc.pages[0].get("section") if doc.pages else doc.name
            excerpt = text.strip()[:300]

            extracted_docs.append(
                {
                    "documentId": doc.documentId,
                    "documentVersionId": doc.documentVersionId,
                    "name": doc.name,
                    "documentType": doc.documentType,
                    "vendorId": doc.vendorId,
                    "attributes": attrs,
                }
            )

            findings.append(
                Finding(
                    findingId=f"doc-extract-{idx:03d}",
                    category=FindingCategory.DOCUMENT_EXTRACTION,
                    subject=f"Document extraction: {doc.name}",
                    claim=f"Extracted {len(attrs)} technical attributes from {doc.documentType} '{doc.name}'.",
                    assessment=AssessmentType.COMPLIANT if attrs else AssessmentType.UNKNOWN,
                    severity=SeverityType.INFO if attrs else SeverityType.MEDIUM,
                    confidence=0.9 if attrs else 0.4,
                    evidence=[
                        EvidenceReference(
                            documentId=doc.documentId,
                            documentVersionId=doc.documentVersionId,
                            page=first_page,
                            section=str(first_section) if first_section else None,
                            excerpt=excerpt,
                            sourceType=EvidenceSourceType.DIRECT,
                            extractionProvenance="deterministic-regex-extractor-v1",
                        )
                    ],
                    limitations=[] if attrs else ["No standard electrical ratings matched."],
                    isInference=False,
                    requiresHumanReview=not bool(attrs),
                    metadata={"attributes": attrs, "vendorId": doc.vendorId},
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
            status=AgentStatus.PARTIAL if unknowns and findings else (AgentStatus.NEEDS_INPUT if not findings else AgentStatus.SUCCEEDED),
            summary=f"Processed {len(extracted_docs)} document(s) with {len(unknowns)} unknown(s).",
            findings=findings,
            structuredData={"extractedDocuments": extracted_docs},
            warnings=warnings,
            unknowns=unknowns,
            requiresHumanReview=bool(warnings or unknowns),
            executionMetadata=ExecutionMetadata(
                provider=ctx.llm.provider_name,
                model=ctx.llm.model_name,
                promptVersion=self.prompt_version,
                durationMs=duration_ms,
                inputTokens=0,
                outputTokens=0,
                estimatedCostUsd=0.0,
            ),
        )
