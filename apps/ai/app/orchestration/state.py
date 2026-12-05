from typing import Any, TypedDict


class ForgeGraphState(TypedDict, total=False):
    """
    Shared state passed between LangGraph nodes during objective execution.
    All fields are JSON-serializable so state can be persisted to CheckpointStore.
    """

    request: dict[str, Any]
    interpreted_intent: str
    plan: dict[str, Any]
    completed_task_keys: list[str]
    agent_results: list[dict[str, Any]]
    verification_summary: dict[str, Any]
    synthesis: dict[str, Any]
    total_usage: dict[str, Any]
    status: str
    errors: list[str]
