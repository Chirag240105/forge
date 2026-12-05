import asyncio
import logging
import re
import time
from app.agents.base import AgentExecutionContext, SpecialistAgent
from app.agents.specification_compliance import extraction
from app.core.exceptions import BudgetExceededError
from app.core.security import sanitize_untrusted_document_text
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
from app.llm.interfaces import LLMUsage


logger = logging.getLogger(__name__)
SUBJECT_SEPARATOR = " \u2014 "  # the UI splits subjects on this
MODEL_TIMEOUT_SECONDS = 40  # the business API gives the whole run 60
INCOMPLETE = "The specification line states more than the offer covers."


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


def _evidence(item: extraction.Grounded, model: str) -> EvidenceReference:
    return EvidenceReference(
        documentId=item.doc.documentId,
        documentVersionId=item.doc.documentVersionId,
        page=item.page,
        section=item.section or item.doc.name,
        excerpt=item.quote,
        sourceType=EvidenceSourceType.DIRECT,
        extractionProvenance=model,
    )


def _judge(
    req: extraction.Requirement, vendor_id: str, offers: list[extraction.Grounded], covered: set
) -> tuple[AssessmentType, SeverityType, str, float, list[str]]:
    """Turns grounded values into an assessment. No model output is trusted for the verdict."""
    spec = req.source
    sign = {"min": ">= ", "max": "<= "}.get(req.comparator, "")
    required = f"{sign}{spec.value} {spec.unit}".strip()
    who = f"Vendor {vendor_id}: {req.name}"
    if not offers:
        return (
            AssessmentType.UNKNOWN, SeverityType.MEDIUM,
            f"{who} has no value that could be quoted from the vendor's documents (required {required}).",
            0.4, ["Missing, or the extracted quote could not be verified."],
        )
    offered = f"{offers[0].value} {offers[0].unit}".strip()
    claim = f"{who} offered {offered} vs required {required}."
    verdicts = {extraction.compare(req, o) for o in offers}
    if len(verdicts) > 1:
        return (
            AssessmentType.UNKNOWN, SeverityType.HIGH,
            f"{who} is stated differently across the vendor's documents (required {required}).",
            0.4, ["Conflicting values between vendor documents."],
        )
    verdict = verdicts.pop()
    if verdict is None:
        return (
            AssessmentType.UNKNOWN, SeverityType.MEDIUM, claim, 0.4,
            ["Values or units cannot be compared automatically."],
        )
    confidence = 0.8 if req.comparator == "text" else 0.9
    if verdict:
        missing = extraction.unstated(
            extraction.line_of(spec), [extraction.line_of(o) for o in offers], covered
        )
        if missing:
            return (
                AssessmentType.UNKNOWN, SeverityType.MEDIUM,
                (
                    f"{claim[:-1]}, but the offer does not state {', '.join(missing)} "
                    "from the same specification line."
                ),
                0.4, [INCOMPLETE],
            )
        return AssessmentType.COMPLIANT, SeverityType.INFO, claim, confidence, []
    return AssessmentType.NON_COMPLIANT, SeverityType.HIGH, claim, confidence, []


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
        """Uses the model to read the documents when one is configured, else three fixed rules."""
        start = time.perf_counter()
        spec_docs = [d for d in ctx.documents if d.documentType == "TECHNICAL_SPECIFICATION"]
        vendor_docs: dict[str, list[AuthorizedDocumentInput]] = {}
        for doc in ctx.documents:
            if doc.documentType in ("BID_SUBMISSION", "DATASHEET") and doc.vendorId:
                vendor_docs.setdefault(doc.vendorId, []).append(doc)

        if ctx.llm.provider_name == "mock" or not spec_docs or not vendor_docs:
            return await self._execute_rules(task, ctx)

        usages: list[LLMUsage] = []
        try:
            result = await asyncio.wait_for(
                self._execute_model(task, ctx, spec_docs, vendor_docs, usages), MODEL_TIMEOUT_SECONDS
            )
            reason = "it found no requirement that could be quoted from the specification"
        except BudgetExceededError:
            raise
        except Exception as exc:  # noqa: BLE001  network, quota, timeout or malformed output
            logger.warning("Model extraction failed: %s", type(exc).__name__)
            result, reason = None, f"the model call failed ({type(exc).__name__})"

        if result is None:
            result = await self._execute_rules(task, ctx)
            result.warnings.append(
                f"Model reading was not used because {reason}. Only the three built-in electrical rules ran."
            )
            result.requiresHumanReview = True

        if usages:  # record what was really spent, even when falling back
            result.executionMetadata = ExecutionMetadata(
                provider=usages[0].provider,
                model=usages[0].model,
                promptVersion="spec-compliance-v2",
                durationMs=int((time.perf_counter() - start) * 1000),
                inputTokens=sum(u.input_tokens for u in usages),
                outputTokens=sum(u.output_tokens for u in usages),
                estimatedCostUsd=round(sum(u.estimated_cost_usd for u in usages), 6),
            )
        return result

    async def _execute_model(
        self,
        task: PlannedTask,
        ctx: AgentExecutionContext,
        spec_docs: list[AuthorizedDocumentInput],
        vendor_docs: dict[str, list[AuthorizedDocumentInput]],
        usages: list[LLMUsage],
    ) -> AgentResult | None:
        requirements, discarded = await extraction.extract_requirements(ctx, spec_docs, usages)
        if not requirements:
            return None
        offers, rejected = await extraction.extract_offers(ctx, requirements, vendor_docs, usages)
        model = usages[0].model

        findings: list[Finding] = []
        matrix: list[dict] = []
        warnings: list[str] = []
        unknowns: list[str] = []
        if discarded:
            unknowns.append(
                f"{discarded} requirement(s) proposed by the model were discarded: not quotable from the specification."
            )
        for vendor_id, count in rejected.items():
            unknowns.append(
                f"Vendor {vendor_id}: {count} value(s) proposed by the model were discarded: not quotable."
            )
        for docs in [spec_docs, *vendor_docs.values()]:
            text, truncated = extraction.prompt_text(docs)
            if truncated:
                unknowns.append(
                    f"Only the first {extraction.MAX_DOCUMENT_CHARS} characters of '{docs[0].name}' were read."
                )
            if sanitize_untrusted_document_text(text)[1]:
                warnings.append(
                    f"Possible prompt-injection text in '{docs[0].name}'. Check these results by hand."
                )

        # Ratings that are checked as requirements of their own.
        covered = {
            key for r in requirements for key in extraction.quantities(f"{r.source.value} {r.source.unit}")
        }
        for vendor_id in vendor_docs:
            for index, req in enumerate(requirements):
                found = offers.get(vendor_id, {}).get(index, [])
                assessment, severity, claim, confidence, limitations = _judge(req, vendor_id, found, covered)
                if assessment == AssessmentType.UNKNOWN:
                    unknowns.append(claim)
                matrix.append(
                    {
                        "requirement": req.name,
                        "vendorId": vendor_id,
                        "required": f"{req.source.value} {req.source.unit}".strip(),
                        "assessment": assessment.value,
                    }
                )
                findings.append(
                    Finding(
                        findingId=f"spec-comp-{len(findings) + 1:03d}",
                        category=FindingCategory.TECHNICAL_COMPLIANCE,
                        subject=f"{req.name}{SUBJECT_SEPARATOR}Vendor {vendor_id}",
                        claim=claim,
                        assessment=assessment,
                        severity=severity,
                        confidence=confidence,
                        evidence=[_evidence(req.source, model), *(_evidence(o, model) for o in found[:3])],
                        limitations=limitations,
                        isInference=False,
                        requiresHumanReview=assessment != AssessmentType.COMPLIANT or bool(warnings),
                    )
                )

        return AgentResult(
            schemaVersion="1.0",
            taskId=task.taskKey,
            objectiveId=ctx.objective_id,
            projectId=ctx.project_id,
            packageId=ctx.package_id,
            agentId=self.agent_type,
            agentVersion="2.0.0",
            status=AgentStatus.SUCCEEDED,
            summary=(
                f"Read {len(requirements)} requirement(s) from the specification and checked "
                f"{len(vendor_docs)} vendor(s). Quotes verified, comparisons done in code."
            ),
            findings=findings,
            structuredData={"complianceMatrix": matrix},
            warnings=warnings,
            unknowns=unknowns,
            requiresHumanReview=any(f.requiresHumanReview for f in findings) or bool(unknowns),
            executionMetadata=ExecutionMetadata(
                provider=ctx.llm.provider_name,
                model=model,
                promptVersion="spec-compliance-v2",
                durationMs=0,
                inputTokens=0,
                outputTokens=0,
                estimatedCostUsd=0.0,
            ),
        )

    async def _execute_rules(self, task: PlannedTask, ctx: AgentExecutionContext) -> AgentResult:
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

                v_excerpt = ""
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

                limitations = (
                    [] if assessment != AssessmentType.UNKNOWN else ["Missing or unparseable vendor technical value."]
                )
                if assessment == AssessmentType.COMPLIANT:
                    checked = {("V" if req_name == "Rated Voltage" else "A", round(req_val, 9))}
                    missing = extraction.unstated(spec_excerpt, [v_excerpt], checked)
                    if missing:
                        assessment, severity, limitations = AssessmentType.UNKNOWN, SeverityType.MEDIUM, [INCOMPLETE]
                        claim = (
                            f"{claim[:-1]}, but the offer does not state {', '.join(missing)} "
                            "from the same specification line."
                        )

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
                        limitations=limitations,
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
