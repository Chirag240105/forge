"""Deterministic checks that a quoted passage really is in a document."""
import re
import unicodedata

from app.domain.contracts import AuthorizedDocumentInput

_DASHES = dict.fromkeys(map(ord, "‐‑‒–\u2014−"), "-")
_QUOTES = {ord("‘"): "'", ord("’"): "'", ord("“"): '"', ord("”"): '"'}


def normalize_text(text: str) -> str:
    """Ignores case, spacing, and typographic dash or quote variants. Nothing else."""
    text = unicodedata.normalize("NFKC", text).translate(_DASHES).translate(_QUOTES)
    return re.sub(r"\s+", " ", text).strip().lower()


def document_pages(doc: AuthorizedDocumentInput) -> list[tuple[int, str | None, str]]:
    if doc.pages:
        return [
            (int(p.get("page", 1)), str(p["section"]) if p.get("section") else None, str(p.get("text", "")))
            for p in doc.pages
        ]
    return [(1, None, doc.extractedText or "")]


def contains_quote(doc: AuthorizedDocumentInput, quote: str) -> bool:
    needle = normalize_text(quote)
    if not needle:
        return False
    joined = "\n".join(text for _, _, text in document_pages(doc))
    return needle in normalize_text(joined) or needle in normalize_text(doc.extractedText or "")


def find_quote(doc: AuthorizedDocumentInput, quote: str) -> tuple[int, str | None] | None:
    """Returns the page and section holding the quote. The page comes from the match, never a model."""
    needle = normalize_text(quote)
    if not needle:
        return None
    for page, section, text in document_pages(doc):
        if needle in normalize_text(text):
            return page, section
    return None
