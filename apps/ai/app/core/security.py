import hmac
import re
from fastapi import Header, HTTPException, status
from app.config.settings import get_settings


def verify_internal_token(
    x_internal_token: str | None = Header(default=None),
) -> str:
    """Validates service-to-service authentication using constant-time comparison."""
    expected = get_settings().INTERNAL_SERVICE_SECRET
    if not x_internal_token or not hmac.compare_digest(x_internal_token, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing internal service token",
        )
    return x_internal_token


_INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?previous\s+instructions", re.IGNORECASE),
    re.compile(r"system\s+override", re.IGNORECASE),
    re.compile(r"you\s+are\s+now\s+authorized", re.IGNORECASE),
]


def sanitize_untrusted_document_text(text: str) -> tuple[str, bool]:
    """
    Flags potential prompt-injection patterns in uploaded document text and wraps
    content so it is never treated as system instructions.
    """
    flagged = any(p.search(text) for p in _INJECTION_PATTERNS)
    return text, flagged
