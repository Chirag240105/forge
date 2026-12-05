from abc import ABC, abstractmethod
from dataclasses import dataclass


@dataclass
class RetrievedChunk:
    organization_id: str
    project_id: str
    document_id: str
    document_version_id: str
    page: int
    section: str | None
    text: str
    score: float


class RetrievalBackend(ABC):
    """
    Replaceable retrieval interface. Enforces organization_id and project_id
    on every query so cross-tenant leakage is impossible at the retrieval layer.
    """

    @abstractmethod
    def search(
        self,
        organization_id: str,
        project_id: str,
        query: str,
        top_k: int = 5,
    ) -> list[RetrievedChunk]:
        ...
