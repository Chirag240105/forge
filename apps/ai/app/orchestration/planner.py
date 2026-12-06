import re
from typing import Any
from app.config.settings import get_settings
from app.core.exceptions import PlanValidationError
from app.domain.contracts import ExecutionPlan, ObjectiveExecutionRequest, PlannedTask
from app.domain.enums import AgentType


def parse_objective_details(req: ObjectiveExecutionRequest) -> dict[str, Any]:
    """Extract structured budget, deadline, package, constraints, and missing info from a free-text objective."""
    raw = req.rawRequest.strip()
    lower = raw.lower()

    budget_match = re.search(
        r"(?:₹|rs\.?|inr|\$|usd|eur|€)\s*[\d,]+(?:\.\d+)?(?:\s*(?:lakh|crore|million|k|m))?",
        raw,
        re.IGNORECASE,
    )
    deadline_match = re.search(
        r"(?:by|before|within)\s+([A-Za-z]+\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2}|\d+\s+(?:weeks?|days?|months?))",
        raw,
        re.IGNORECASE,
    )
    package_match = re.search(
        r"(?:the\s+)?([A-Za-z0-9\-\s]{3,40}?package)",
        raw,
        re.IGNORECASE,
    )

    constraints: list[str] = []
    for kw in ("480v", "3200a", "65ka", "nema", "ip42", "iec 61439", "warranty", "compliance", "certif"):
        if kw in lower:
            constraints.append(kw)

    missing_info: list[str] = []
    if len(req.authorizedDocuments) == 0:
        missing_info.append("No authorized procurement documents attached")
    if len(req.bids) == 0:
        missing_info.append("No vendor bid submissions attached")
    if not deadline_match:
        missing_info.append("No explicit delivery deadline or lead-time constraint stated")

    return {
        "raw_objective": raw,
        "budget": budget_match.group(0).strip() if budget_match else None,
        "deadline": deadline_match.group(1).strip() if deadline_match else None,
        "package": package_match.group(1).strip() if package_match else None,
        "constraints": constraints,
        "available_data": {
            "document_count": len(req.authorizedDocuments),
            "bid_count": len(req.bids),
            "document_types": sorted({d.documentType for d in req.authorizedDocuments}),
        },
        "missing_information": missing_info,
    }


def build_execution_plan(req: ObjectiveExecutionRequest) -> ExecutionPlan:
    """
    Creates a bounded, dependency-aware execution plan selecting only the
    specialist agents relevant to the objective and available context.
    """
    text = req.rawRequest.lower()
    tasks: list[PlannedTask] = []
    has_docs = len(req.authorizedDocuments) > 0
    has_bids = len(req.bids) > 0

    if has_docs:
        tasks.append(
            PlannedTask(
                taskKey="extract-documents",
                agentType=AgentType.DOCUMENT_INTELLIGENCE,
                description="Extract structured technical attributes and source spans from authorized documents.",
                dependsOn=[],
                acceptanceCriteria=["All documents parsed with page/section references"],
                maxTokens=6000,
                maxCostUsd=0.15,
            )
        )

    doc_dep = ["extract-documents"] if has_docs else []

    if has_bids or any(k in text for k in ("bid", "commercial", "price", "cost", "compare")):
        tasks.append(
            PlannedTask(
                taskKey="analyze-bids",
                agentType=AgentType.BID_ANALYSIS,
                description="Normalize and deterministically compare commercial bids, exclusions, and terms.",
                dependsOn=doc_dep,
                acceptanceCriteria=["Deterministic Decimal totals and explicit exclusions"],
                maxTokens=8000,
                maxCostUsd=0.25,
            )
        )

    has_spec = any(d.documentType == "TECHNICAL_SPECIFICATION" for d in req.authorizedDocuments)
    if has_spec or any(k in text for k in ("spec", "compliance", "technical", "rating")):
        tasks.append(
            PlannedTask(
                taskKey="check-spec-compliance",
                agentType=AgentType.SPECIFICATION_COMPLIANCE,
                description="Evaluate vendor technical offers against project specification requirements.",
                dependsOn=doc_dep,
                acceptanceCriteria=["Every finding cites spec and vendor sources; missing = UNKNOWN"],
                maxTokens=10000,
                maxCostUsd=0.30,
            )
        )

    if any(k in text for k in ("delivery", "schedule", "lead time", "risk")):
        tasks.append(
            PlannedTask(
                taskKey="assess-delivery-risk",
                agentType=AgentType.DELIVERY_RISK,
                description="Compare stated supplier lead times against required-on-site date.",
                dependsOn=doc_dep,
                acceptanceCriteria=["Deterministic date/week buffer calculation"],
                maxTokens=5000,
                maxCostUsd=0.15,
            )
        )

    if any(k in text for k in ("vendor", "qualification", "certif")):
        tasks.append(
            PlannedTask(
                taskKey="assess-vendor-qualification",
                agentType=AgentType.VENDOR_INTELLIGENCE,
                description="Audit vendor qualification evidence and missing certifications.",
                dependsOn=[],
                acceptanceCriteria=["Provenance-backed qualification summary"],
                maxTokens=5000,
                maxCostUsd=0.15,
            )
        )

    if any(k in text for k in ("alternative", "substitute", "discover", "product discovery")):
        tasks.append(
            PlannedTask(
                taskKey="discover-alternatives",
                agentType=AgentType.PRODUCT_DISCOVERY,
                description="Identify candidate alternative products if authorized catalog sources exist.",
                dependsOn=doc_dep,
                acceptanceCriteria=["All candidates flagged for engineering review"],
                maxTokens=5000,
                maxCostUsd=0.15,
            )
        )

    if not tasks:
        tasks.append(
            PlannedTask(
                taskKey="extract-documents",
                agentType=AgentType.DOCUMENT_INTELLIGENCE,
                description="Inspect available project context and identify missing inputs.",
                dependsOn=[],
                acceptanceCriteria=["Explicitly report missing documents or bids"],
                maxTokens=4000,
                maxCostUsd=0.10,
            )
        )

    total_budget = round(sum(t.maxCostUsd for t in tasks), 2)
    plan = ExecutionPlan(
        schemaVersion="1.0",
        objectiveId=req.objectiveId,
        maxParallel=3,
        totalBudgetUsd=total_budget,
        tasks=tasks,
    )
    validate_execution_plan(plan)
    return plan


def validate_execution_plan(plan: ExecutionPlan) -> None:
    """Validates task count, budget ceilings, and DAG acyclicity."""
    settings = get_settings()
    if len(plan.tasks) > settings.MAX_TASKS_PER_OBJECTIVE:
        raise PlanValidationError(
            f"Plan exceeds maximum task limit ({len(plan.tasks)} > {settings.MAX_TASKS_PER_OBJECTIVE})"
        )
    if plan.totalBudgetUsd > settings.OBJECTIVE_MAX_COST_USD:
        raise PlanValidationError(
            f"Plan budget (${plan.totalBudgetUsd}) exceeds objective ceiling (${settings.OBJECTIVE_MAX_COST_USD})"
        )

    keys = {t.taskKey for t in plan.tasks}
    if len(keys) != len(plan.tasks):
        raise PlanValidationError("Duplicate taskKey in execution plan")

    for t in plan.tasks:
        for dep in t.dependsOn:
            if dep not in keys:
                raise PlanValidationError(f"Task '{t.taskKey}' depends on unknown task '{dep}'")

    # Kahn's algorithm for cycle detection
    in_degree = {t.taskKey: len(t.dependsOn) for t in plan.tasks}
    children: dict[str, list[str]] = {t.taskKey: [] for t in plan.tasks}
    for t in plan.tasks:
        for dep in t.dependsOn:
            children[dep].append(t.taskKey)

    queue = [k for k, deg in in_degree.items() if deg == 0]
    visited = 0
    while queue:
        curr = queue.pop(0)
        visited += 1
        for nxt in children[curr]:
            in_degree[nxt] -= 1
            if in_degree[nxt] == 0:
                queue.append(nxt)

    if visited != len(plan.tasks):
        raise PlanValidationError("Execution plan contains a dependency cycle")
