# ADR-003: Document Extraction and OCR Stack

- **Status:** Proposed / Phased Implementation
- **Date:** 2026-12-05
- **Owner:** Forge AI Engineering

## Context
Construction procurement packages include PDFs (specifications, datasheets, quotes), DOCX, XLSX/CSV bills of quantities, and potentially scanned PDFs. The ingestion pipeline must preserve page, section, and table references.

## Decision
Place all document parsing behind a `DocumentParser` interface in `apps/ai/app/document_intelligence/parsers/`. Implement native deterministic parsers first:
- **PDF:** `pypdf` for text-layer extraction with page numbers.
- **DOCX:** `python-docx` for paragraphs, headings, and tables.
- **XLSX / CSV:** `openpyxl` and Python `csv` for structured tabular extraction with sheet and row coordinates.
- **OCR:** Define an `OCRProvider` interface; mark scanned/image-only PDFs with `OCR_REQUIRED` or `PARTIAL` warning when no OCR provider is configured rather than silently failing or fabricating text.

## Alternatives Considered
- **Unstructured / LlamaParse / AWS Textract upfront:** Adds external API costs or heavy system dependencies before evaluating extraction accuracy on real switchgear packages.

## Consequences
- Zero external API cost for text-based PDFs, DOCX, XLSX, and CSV.
- Scanned PDFs are explicitly flagged as requiring OCR until a cloud OCR provider (e.g. Textract) is enabled.
