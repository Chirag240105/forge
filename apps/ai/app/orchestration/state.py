from typing import Any, TypedDict


class ForgeGraphState(TypedDict, total=False):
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
