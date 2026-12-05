import re
from app.domain.contracts import AuthorizedDocumentInput
from app.retrieval.interfaces import RetrievalBackend, RetrievedChunk


class ScopedKeywordRetriever(RetrievalBackend):
    """
    Budget-conscious MVP retriever operating strictly over authorized project documents.
    Qdrant can be plugged into RetrievalBackend later without changing agent code.
    """

    def __init__(self, documents: list[AuthorizedDocumentInput], organization_id: str, project_id: str) -> None:
        self._chunks: list[RetrievedChunk] = []
        for doc in documents:
            if doc.pages:
                for p in doc.pages:
                    text = str(p.get("text", "")).strip()
                    if text:
                        self._chunks.append(
                            RetrievedChunk(
                                organization_id=organization_id,
                                project_id=project_id,
                                document_id=doc.documentId,
                                document_version_id=doc.documentVersionId,
                                page=int(p.get("page", 1)),
                                section=p.get("section"),
                                text=text,
                                score=0.0,
                            )
                        )
            elif doc.extractedText:
                self._chunks.append(
                    RetrievedChunk(
                        organization_id=organization_id,
                        project_id=project_id,
                        document_id=doc.documentId,
                        document_version_id=doc.documentVersionId,
                        page=1,
                        section=doc.name,
                        text=doc.extractedText,
                        score=0.0,
                    )
                )

    def search(
        self,
        organization_id: str,
        project_id: str,
        query: str,
        top_k: int = 5,
    ) -> list[RetrievedChunk]:
        terms = {t.lower() for t in re.findall(r"[a-zA-Z0-9]+", query) if len(t) > 2}
        scored: list[RetrievedChunk] = []
        for chunk in self._chunks:
            if chunk.organization_id != organization_id or chunk.project_id != project_id:
                continue
            lower_text = chunk.text.lower()
            hits = sum(1 for t in terms if t in lower_text)
            if hits > 0 or not terms:
                scored.append(
                    RetrievedChunk(
                        organization_id=chunk.organization_id,
                        project_id=chunk.project_id,
                        document_id=chunk.document_id,
                        document_version_id=chunk.document_version_id,
                        page=chunk.page,
                        section=chunk.section,
                        text=chunk.text,
                        score=float(hits) / max(1, len(terms)),
                    )
                )
        scored.sort(key=lambda c: c.score, reverse=True)
        return scored[:top_k]
