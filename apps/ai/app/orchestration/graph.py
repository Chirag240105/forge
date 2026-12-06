import asyncio
from langgraph.graph import END, START, StateGraph
from app.agents.base import AgentExecutionContext
from app.agents.registry import get_agent
from app.config.settings import get_settings
from app.domain.contracts import (
    AgentResult,
    ExecutionMetadata,
    ExecutionPlan,
    ObjectiveExecutionRequest,
)
from app.domain.enums import AgentStatus
from app.llm.factory import get_llm_provider
from app.llm.interfaces import TokenBudgetTracker
from app.orchestration.planner import build_execution_plan, parse_objective_details
from app.orchestration.state import ForgeGraphState
from app.persistence.checkpointing import get_checkpoint_store
from app.synthesis.report_builder import build_synthesis
from app.verification.verifier import VerificationSummary, verify_agent_results


def _node_validate_request(state: ForgeGraphState) -> ForgeGraphState:
    """Validates the incoming ObjectiveExecutionRequest payload and initializes graph collections."""
    req = ObjectiveExecutionRequest.model_validate(state["request"])
    return {
        "request": req.model_dump(),
        "completed_task_keys": list(state.get("completed_task_keys", [])),
        "agent_results": list(state.get("agent_results", [])),
        "errors": list(state.get("errors", [])),
        "status": "VALIDATED",
    }


def _node_interpret_objective(state: ForgeGraphState) -> ForgeGraphState:
    """Normalizes the user's natural-language procurement objective and extracts structured constraints."""
    req = ObjectiveExecutionRequest.model_validate(state["request"])
    parsed = parse_objective_details(req)
    return {
        "interpreted_intent": req.rawRequest.strip(),
        "parsed_objective": parsed,
        "status": "INTERPRETED",
    }


def _node_create_plan(state: ForgeGraphState) -> ForgeGraphState:
    """Builds and checkpoints a bounded, dependency-aware task graph (skips if resuming)."""
    if state.get("plan"):
        return {"status": "PLANNED"}
    req = ObjectiveExecutionRequest.model_validate(state["request"])
    parsed = state.get("parsed_objective") or {}
    avail = parsed.get("available_data") or {}
    if avail.get("document_count", 0) == 0 and avail.get("bid_count", 0) == 0 and not req.authorizedDocuments and not req.bids:
        return {
            "status": "AWAITING_CLARIFICATION",
            "synthesis": {
                "recommendation": "Clarification required before execution.",
                "openQuestions": parsed.get("missing_information", ["Please attach procurement documents or vendor bids."]),
            },
        }
    plan = build_execution_plan(req)
    next_state = {**state, "plan": plan.model_dump(), "status": "PLANNED"}
    get_checkpoint_store().save(req.executionId, dict(next_state))
    return {"plan": plan.model_dump(), "status": "PLANNED"}


async def _node_execute_agents(state: ForgeGraphState) -> ForgeGraphState:
    """
    Executes planned specialist agents in topological dependency waves, enforcing
    concurrency limits, isolating individual agent failures, and checkpointing each wave.
    """
    settings = get_settings()
    req = ObjectiveExecutionRequest.model_validate(state["request"])
    plan = ExecutionPlan.model_validate(state["plan"])
    llm = get_llm_provider()
    budget = TokenBudgetTracker(
        max_tokens=settings.OBJECTIVE_MAX_TOKENS,
        max_cost_usd=settings.OBJECTIVE_MAX_COST_USD,
    )

    completed_keys = set(state.get("completed_task_keys", []))
    results_dicts = list(state.get("agent_results", []))
    prior_results: dict[str, AgentResult] = {
        r["taskId"]: AgentResult.model_validate(r) for r in results_dicts
    }
    errors = list(state.get("errors", []))

    ctx = AgentExecutionContext(
        organization_id=req.organizationId,
        project_id=req.projectId,
        package_id=req.packageId,
        objective_id=req.objectiveId,
        execution_id=req.executionId,
        raw_request=req.rawRequest,
        package_context=req.packageContext,
        documents=req.authorizedDocuments,
        bids=req.bids,
        llm=llm,
        budget_tracker=budget,
        prior_results=prior_results,
    )

    # Execute tasks in topological waves respecting dependencies & maxParallel
    remaining = [t for t in plan.tasks if t.taskKey not in completed_keys]
    while remaining:
        ready = [t for t in remaining if all(dep in completed_keys for dep in t.dependsOn)]
        if not ready:
            break
        batch = ready[: plan.maxParallel]

        async def _run_one(task):
            agent = get_agent(task.agentType)
            try:
                res = await agent.execute(task, ctx)
                return task.taskKey, res, None
            except Exception as exc:
                failed_res = AgentResult(
                    schemaVersion="1.0",
                    taskId=task.taskKey,
                    objectiveId=req.objectiveId,
                    projectId=req.projectId,
                    packageId=req.packageId,
                    agentId=task.agentType,
                    status=AgentStatus.FAILED,
                    summary=f"Agent execution failed: {exc}",
                    findings=[],
                    warnings=[str(exc)],
                    unknowns=[],
                    requiresHumanReview=True,
                    executionMetadata=ExecutionMetadata(
                        provider=llm.provider_name,
                        model=llm.model_name,
                        promptVersion=agent.prompt_version,
                        durationMs=0,
                        inputTokens=0,
                        outputTokens=0,
                        estimatedCostUsd=0.0,
                    ),
                )
                return task.taskKey, failed_res, str(exc)

        batch_outcomes = await asyncio.gather(*[_run_one(t) for t in batch])
        for task_key, res, err in batch_outcomes:
            completed_keys.add(task_key)
            prior_results[task_key] = res
            results_dicts.append(res.model_dump())
            if err:
                errors.append(f"{task_key}: {err}")

        remaining = [t for t in remaining if t.taskKey not in completed_keys]
        # Persist checkpoint after each wave for crash recovery
        get_checkpoint_store().save(
            req.executionId,
            {
                **state,
                "completed_task_keys": sorted(completed_keys),
                "agent_results": results_dicts,
                "errors": errors,
                "status": "EXECUTING",
            },
        )

    total_in = sum(r["executionMetadata"]["inputTokens"] for r in results_dicts)
    total_out = sum(r["executionMetadata"]["outputTokens"] for r in results_dicts)
    total_cost = round(sum(r["executionMetadata"]["estimatedCostUsd"] for r in results_dicts), 6)

    return {
        "completed_task_keys": sorted(completed_keys),
        "agent_results": results_dicts,
        "errors": errors,
        "total_usage": {
            "inputTokens": total_in,
            "outputTokens": total_out,
            "estimatedCostUsd": total_cost,
        },
        "status": "EXECUTED",
    }


def _node_verify_evidence(state: ForgeGraphState) -> ForgeGraphState:
    req = ObjectiveExecutionRequest.model_validate(state["request"])
    results = [AgentResult.model_validate(r) for r in state.get("agent_results", [])]
    summary = verify_agent_results(results, req.authorizedDocuments)
    replan_count = int(state.get("replan_count", 0))
    errors = list(state.get("errors", []))
    if summary.rejected_count > 0 and replan_count < 2:
        errors.append(
            f"Verification rejected {summary.rejected_count} finding(s) on attempt {replan_count + 1}; retrying."
        )
    return {
        "agent_results": [r.model_dump() for r in results],
        "verification_summary": {
            "verifiedCount": summary.verified_count,
            "rejectedCount": summary.rejected_count,
            "needsHumanReviewCount": summary.needs_human_review_count,
            "conflicts": summary.conflicts,
            "notes": summary.notes,
        },
        "replan_count": replan_count + (1 if summary.rejected_count > 0 and replan_count < 2 else 0),
        "errors": errors,
        "status": "VERIFIED",
    }


def _route_after_verify(state: ForgeGraphState) -> str:
    v_sum = state.get("verification_summary", {})
    replan_count = int(state.get("replan_count", 0))
    if v_sum.get("rejectedCount", 0) > 0 and replan_count <= 2 and len(state.get("errors", [])) > 0:
        # Only retry if we haven't exceeded max 2 retries
        if replan_count < 2:
            return "execute_agents"
    return "synthesize"


def _node_synthesize(state: ForgeGraphState) -> ForgeGraphState:
    req = ObjectiveExecutionRequest.model_validate(state["request"])
    results = [AgentResult.model_validate(r) for r in state.get("agent_results", [])]
    v_raw = state.get("verification_summary", {})
    v_sum = VerificationSummary(
        verified_count=v_raw.get("verifiedCount", 0),
        rejected_count=v_raw.get("rejectedCount", 0),
        needs_human_review_count=v_raw.get("needsHumanReviewCount", 0),
        conflicts=v_raw.get("conflicts", []),
        notes=v_raw.get("notes", []),
    )
    synthesis = build_synthesis(req.rawRequest, results, v_sum)
    final_status = "NEEDS_ATTENTION" if v_sum.rejected_count > 0 else "AWAITING_HUMAN_REVIEW"
    final_state = {
        **state,
        "synthesis": synthesis,
        "status": final_status,
    }
    get_checkpoint_store().save(req.executionId, dict(final_state))
    return {
        "synthesis": synthesis,
        "status": final_status,
    }


def _route_after_plan(state: ForgeGraphState) -> str:
    if state.get("status") == "AWAITING_CLARIFICATION":
        return END
    return "execute_agents"


def build_forge_graph():
    graph = StateGraph(ForgeGraphState)
    graph.add_node("validate_request", _node_validate_request)
    graph.add_node("interpret_objective", _node_interpret_objective)
    graph.add_node("create_plan", _node_create_plan)
    graph.add_node("execute_agents", _node_execute_agents)
    graph.add_node("verify_evidence", _node_verify_evidence)
    graph.add_node("synthesize", _node_synthesize)

    graph.add_edge(START, "validate_request")
    graph.add_edge("validate_request", "interpret_objective")
    graph.add_edge("interpret_objective", "create_plan")
    graph.add_conditional_edges(
        "create_plan",
        _route_after_plan,
        {"execute_agents": "execute_agents", END: END},
    )
    graph.add_edge("execute_agents", "verify_evidence")
    graph.add_conditional_edges(
        "verify_evidence",
        _route_after_verify,
        {"execute_agents": "execute_agents", "synthesize": "synthesize"},
    )
    graph.add_edge("synthesize", END)
    return graph.compile()


_compiled_graph = build_forge_graph()


async def run_objective_workflow(req: ObjectiveExecutionRequest) -> ForgeGraphState:
    initial: ForgeGraphState = {"request": req.model_dump()}
    return await _compiled_graph.ainvoke(initial)


async def resume_objective_workflow(execution_id: str) -> ForgeGraphState:
    saved = get_checkpoint_store().load(execution_id)
    if not saved:
        raise ValueError(f"No checkpoint found for executionId '{execution_id}'")
    return await _compiled_graph.ainvoke(saved)  # type: ignore[arg-type]


async def resume_with_updated_inputs(
    execution_id: str,
    invalidated_task_keys: list[str] | None = None,
    updated_request: ObjectiveExecutionRequest | None = None,
) -> ForgeGraphState:
    """
    Selectively invalidate only the affected tasks (and their downstream DAG dependents)
    when new data arrives (e.g., a revised vendor quote), then resume without re-running
    unaffected completed tasks.
    """
    saved = get_checkpoint_store().load(execution_id)
    if not saved:
        raise ValueError(f"No checkpoint found for executionId '{execution_id}'")

    if updated_request is not None:
        saved["request"] = updated_request.model_dump()

    to_invalidate = set(invalidated_task_keys or [])
    plan_data = saved.get("plan") or {}
    tasks = plan_data.get("tasks", [])
    # Propagate invalidation to downstream dependents
    changed = True
    while changed:
        changed = False
        for t in tasks:
            if t["taskKey"] not in to_invalidate and any(d in to_invalidate for d in t.get("dependsOn", [])):
                to_invalidate.add(t["taskKey"])
                changed = True

    if to_invalidate:
        saved["completed_task_keys"] = [
            k for k in saved.get("completed_task_keys", []) if k not in to_invalidate
        ]
        saved["agent_results"] = [
            r for r in saved.get("agent_results", []) if r.get("taskId") not in to_invalidate
        ]
        saved["replan_count"] = 0

    return await _compiled_graph.ainvoke(saved)  # type: ignore[arg-type]
