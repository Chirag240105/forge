import base64
import csv
import io
from dataclasses import dataclass, field
from docx import Document as DocxDocument
import openpyxl
from pypdf import PdfReader


@dataclass
class ExtractedPage:
    page: int
    section: str | None
    text: str


@dataclass
class ParsedDocument:
    page_count: int
    extracted_text: str
    pages: list[ExtractedPage] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def parse_document_bytes(file_name: str, mime_type: str, raw_bytes: bytes) -> ParsedDocument:
    """
    Deterministic document parser supporting PDF, DOCX, XLSX, CSV, and TXT.
    Preserves page/sheet/section references and flags scanned PDFs as requiring OCR.
    """
    lower = file_name.lower()
    warnings: list[str] = []
    pages: list[ExtractedPage] = []

    if lower.endswith(".pdf") or mime_type == "application/pdf":
        reader = PdfReader(io.BytesIO(raw_bytes))
        for idx, page in enumerate(reader.pages, start=1):
            text = (page.extract_text() or "").strip()
            pages.append(ExtractedPage(page=idx, section=f"Page {idx}", text=text))
        if all(not p.text for p in pages):
            warnings.append("OCR_REQUIRED: PDF contains no extractable text layer.")
    elif lower.endswith(".docx") or "wordprocessingml" in mime_type:
        doc = DocxDocument(io.BytesIO(raw_bytes))
        lines = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
        for table in doc.tables:
            for row in table.rows:
                lines.append(" | ".join(cell.text.strip() for cell in row.cells))
        pages.append(ExtractedPage(page=1, section="Document Body", text="\n".join(lines)))
    elif lower.endswith(".xlsx") or "spreadsheetml" in mime_type:
        wb = openpyxl.load_workbook(io.BytesIO(raw_bytes), data_only=True)
        for idx, sheet_name in enumerate(wb.sheetnames, start=1):
            sheet = wb[sheet_name]
            rows_text = []
            for row in sheet.iter_rows(values_only=True):
                vals = [str(v) if v is not None else "" for v in row]
                if any(vals):
                    rows_text.append(" | ".join(vals))
            pages.append(ExtractedPage(page=idx, section=sheet_name, text="\n".join(rows_text)))
    elif lower.endswith(".csv") or mime_type == "text/csv":
        decoded = raw_bytes.decode("utf-8", errors="replace")
        reader_csv = csv.reader(io.StringIO(decoded))
        rows_text = [" | ".join(row) for row in reader_csv if any(row)]
        pages.append(ExtractedPage(page=1, section="CSV Table", text="\n".join(rows_text)))
    else:
        decoded = raw_bytes.decode("utf-8", errors="replace")
        pages.append(ExtractedPage(page=1, section="Plain Text", text=decoded.strip()))

    full_text = "\n\n".join(p.text for p in pages if p.text)
    return ParsedDocument(
        page_count=max(1, len(pages)),
        extracted_text=full_text[:100000],
        pages=pages,
        warnings=warnings,
    )


def decode_base64_payload(content_base64: str) -> bytes:
    return base64.b64decode(content_base64.encode("ascii"))
