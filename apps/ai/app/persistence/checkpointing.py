from abc import ABC, abstractmethod
from datetime import datetime, timezone
from typing import Any
from pymongo import MongoClient
from app.config.settings import get_settings


class CheckpointStore(ABC):
    """Persistence interface for LangGraph workflow state and crash recovery."""

    @abstractmethod
    def save(self, execution_id: str, state: dict[str, Any]) -> None:
        ...

    @abstractmethod
    def load(self, execution_id: str) -> dict[str, Any] | None:
        ...


class InMemoryCheckpointStore(CheckpointStore):
    def __init__(self) -> None:
        self._store: dict[str, dict[str, Any]] = {}

    def save(self, execution_id: str, state: dict[str, Any]) -> None:
        self._store[execution_id] = dict(state)

    def load(self, execution_id: str) -> dict[str, Any] | None:
        val = self._store.get(execution_id)
        return dict(val) if val is not None else None


class MongoCheckpointStore(CheckpointStore):
    def __init__(self, uri: str, db_name: str) -> None:
        self._client = MongoClient(uri, serverSelectionTimeoutMS=5000)
        self._col = self._client[db_name]["langgraphCheckpoints"]
        self._col.create_index("executionId", unique=True)

    def save(self, execution_id: str, state: dict[str, Any]) -> None:
        self._col.update_one(
            {"executionId": execution_id},
            {
                "$set": {
                    "executionId": execution_id,
                    "state": state,
                    "updatedAt": datetime.now(timezone.utc),
                }
            },
            upsert=True,
        )

    def load(self, execution_id: str) -> dict[str, Any] | None:
        doc = self._col.find_one({"executionId": execution_id})
        if not doc:
            return None
        return dict(doc.get("state", {}))


_checkpoint_store: CheckpointStore | None = None


def get_checkpoint_store() -> CheckpointStore:
    global _checkpoint_store
    if _checkpoint_store is not None:
        return _checkpoint_store
    settings = get_settings()
    if settings.CHECKPOINT_BACKEND == "mongo":
        _checkpoint_store = MongoCheckpointStore(settings.MONGODB_URI, settings.MONGODB_DB)
    else:
        _checkpoint_store = InMemoryCheckpointStore()
    return _checkpoint_store


def set_checkpoint_store(store: CheckpointStore | None) -> None:
    global _checkpoint_store
    _checkpoint_store = store
