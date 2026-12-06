from decimal import Decimal
import re
import time
from typing import Any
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


def _find_page_for_span(pages: list[dict[str, Any]], quote: str) -> int:
    for p in pages:
        if quote in str(p.get("text", "")):
            return int(p.get("page", 1))
    return int(pages[0].get("page", 1)) if pages else 1


def _verify_quote_in_text(text: str, quote: str) -> bool:
    return bool(quote) and quote in text


def _extract_bid_fields(text: str, pages: list[dict[str, Any]]) -> tuple[dict[str, Any], list[str]]:
    fields: dict[str, Any] = {}
    open_questions: list[str] = []

    price_match = re.search(
        r"(?:base\s+price|total\s+price|price|amount)[:\s]*((?:INR|USD|EUR|₹|\$|€)\s*[\d,]+(?:\.\d+)?(?:\s*(?:lakh|crore|million|k|m))?)",
        text,
        re.IGNORECASE,
    )
    if price_match:
        quote = price_match.group(0).strip()
        raw_val = price_match.group(1).strip()
        if _verify_quote_in_text(text, quote):
            currency = "INR" if ("INR" in raw_val.upper() or "₹" in raw_val) else ("USD" if ("USD" in raw_val.upper() or "$" in raw_val) else "EUR")
            digits = re.sub(r"[^\d.]", "", raw_val)
            norm = Decimal(digits) if digits else Decimal("0")
            if "lakh" in raw_val.lower():
                norm = norm * Decimal("100000")
            elif "crore" in raw_val.lower():
                norm = norm * Decimal("10000000")
            fields["basePrice"] = {
                "originalValue": raw_val,
                "normalizedValue": str(norm),
                "unit": "CURRENCY",
                "currency": currency,
                "sourceQuote": quote,
                "page": _find_page_for_span(pages, quote),
                "sourceType": "DIRECT",
            }
        else:
            open_questions.append("Extracted base price quote could not be verified against document text.")
    else:
        open_questions.append("Base price is missing from bid document.")

    lead_match = re.search(
        r"(?:lead\s+time|delivery(?:\s+within)?)[:\s]*(\d+)\s*(weeks?|days?|months?)",
        text,
        re.IGNORECASE,
    )
    if lead_match:
        quote = lead_match.group(0).strip()
        if _verify_quote_in_text(text, quote):
            qty = Decimal(lead_match.group(1))
            unit_raw = lead_match.group(2).lower()
            weeks = qty if "week" in unit_raw else (qty * Decimal("4") if "month" in unit_raw else (qty / Decimal("7")))
            fields["leadTime"] = {
                "originalValue": f"{lead_match.group(1)} {lead_match.group(2)}",
                "normalizedValue": str(weeks.quantize(Decimal("0.01"))),
                "unit": "WEEKS",
                "currency": None,
                "sourceQuote": quote,
                "page": _find_page_for_span(pages, quote),
                "sourceType": "DIRECT",
            }
    else:
        open_questions.append("Lead time is missing from bid document.")

    warranty_match = re.search(
        r"(?:warranty)[:\s]*(\d+)\s*(months?|years?)",
        text,
        re.IGNORECASE,
    )
    if warranty_match:
        quote = warranty_match.group(0).strip()
        if _verify_quote_in_text(text, quote):
            qty = int(warranty_match.group(1))
            months = qty * 12 if "year" in warranty_match.group(2).lower() else qty
            fields["warranty"] = {
                "originalValue": f"{warranty_match.group(1)} {warranty_match.group(2)}",
                "normalizedValue": str(months),
                "unit": "MONTHS",
                "currency": None,
                "sourceQuote": quote,
                "page": _find_page_for_span(pages, quote),
                "sourceType": "DIRECT",
            }

    for key, pattern in (
        ("taxes", r"(?:taxes|gst|vat)[:\s]*([^\n.;]{3,80})"),
        ("freight", r"(?:freight|incoterms|shipping)[:\s]*([^\n.;]{3,80})"),
        ("paymentTerms", r"(?:payment\s+terms)[:\s]*([^\n.;]{3,80})"),
    ):
        m = re.search(pattern, text, re.IGNORECASE)
        if m:
            quote = m.group(0).strip()
            if _verify_quote_in_text(text, quote):
                fields[key] = {
                    "originalValue": m.group(1).strip(),
                    "normalizedValue": m.group(1).strip(),
                    "unit": "TEXT",
                    "currency": None,
                    "sourceQuote": quote,
                    "page": _find_page_for_span(pages, quote),
                    "sourceType": "DIRECT",
                }

    exclusions: list[dict[str, Any]] = []
    for m in re.finditer(r"(?:excludes?|exclusions?)[:\s]*([^\n.;]{3,100})", text, re.IGNORECASE):
        quote = m.group(0).strip()
        if _verify_quote_in_text(text, quote):
            exclusions.append({
                "item": m.group(1).strip(),
                "sourceQuote": quote,
                "page": _find_page_for_span(pages, quote),
                "sourceType": "DIRECT",
            })
    fields["exclusions"] = exclusions

    inclusions: list[dict[str, Any]] = []
    for m in re.finditer(r"(?:includes?|inclusions?)[:\s]*([^\n.;]{3,100})", text, re.IGNORECASE):
        quote = m.group(0).strip()
        if _verify_quote_in_text(text, quote):
            inclusions.append({
                "item": m.group(1).strip(),
                "sourceQuote": quote,
                "page": _find_page_for_span(pages, quote),
                "sourceType": "DIRECT",
            })
    fields["inclusions"] = inclusions
    fields["isComplete"] = "basePrice" in fields and "leadTime" in fields

    return fields, open_questions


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
            bid_fields: dict[str, Any] = {}
            if doc.documentType == "BID_SUBMISSION":
                bid_fields, bid_questions = _extract_bid_fields(text, doc.pages)
                unknowns.extend(bid_questions)
                if not bid_fields.get("isComplete", False):
                    warnings.append(
                        f"Bid document '{doc.name}' is incomplete; flagged incomplete and not cheapest by default."
                    )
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
                    "bidFields": bid_fields,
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
                provider="deterministic",
                model="regex-extractor-v1",
                promptVersion=self.prompt_version,
                durationMs=duration_ms,
                inputTokens=0,
                outputTokens=0,
                estimatedCostUsd=0.0,
            ),
        )
