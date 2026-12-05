# Forge Specialist Agents

All 6 specialist agents implement `SpecialistAgent` (`apps/ai/app/agents/base.py`) and return schema-validated `AgentResult` payloads (`packages/contracts/schemas/agent-result.v1.json`):

1. **Document Intelligence (`DOCUMENT_INTELLIGENCE`)**: Extracts technical ratings and source spans; flags prompt-injection patterns and OCR-required PDFs.
2. **Bid Analysis (`BID_ANALYSIS`)**: Deterministic `Decimal` bid leveling, delta calculations, exclusions, and missing commercial terms.
3. **Specification Compliance (`SPECIFICATION_COMPLIANCE`)**: Deterministic unit normalization (`A`/`kA`, `V`/`kV`), requirement-vs-offer comparison citing both spec and vendor sources; missing values marked `UNKNOWN`.
4. **Vendor Intelligence (`VENDOR_INTELLIGENCE`)**: Audits qualification certificates on file without fabricating vendor history.
5. **Delivery Risk (`DELIVERY_RISK`)**: Deterministic lead-time vs `requiredOnSiteDate` schedule buffer analysis.
6. **Product Discovery (`PRODUCT_DISCOVERY`)**: Policy-gated candidate discovery; disabled for external catalogs in MVP until authorized sources are configured.
