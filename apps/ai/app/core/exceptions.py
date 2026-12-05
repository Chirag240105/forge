class ForgeAIError(Exception):
    """Base exception for Forge AI service."""


class UnauthorizedServiceError(ForgeAIError):
    """Raised when internal service-to-service authentication fails."""


class PlanValidationError(ForgeAIError):
    """Raised when a generated task plan violates policy or DAG constraints."""


class BudgetExceededError(ForgeAIError):
    """Raised when token or cost ceilings are exceeded."""


class DocumentExtractionError(ForgeAIError):
    """Raised when document parsing fails."""
