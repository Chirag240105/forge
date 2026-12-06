from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from app.core.security import verify_internal_token
from app.document_intelligence.processing import decode_base64_payload, parse_document_bytes
from app.domain.contracts import ObjectiveExecutionRequest
from app.orchestration.graph import resume_objective_workflow, run_objective_workflow
from app.persistence.checkpointing import get_checkpoint_store

router = APIRouter()


class DocumentProcessingRequest(BaseModel):
    correlationId: str
    organizationId: str
    projectId: str
    documentId: str
    documentVersionId: str
    fileName: str
    mimeType: str
    contentBase64: str | None = None
    s3Bucket: str | None = None
    s3Key: str | None = None


class ResumeRequest(BaseModel):
    organizationId: str
    projectId: str


@router.get("/health")
async def health():
    """Lightweight liveness probe for Docker and load balancers."""
    return {"status": "ok", "service": "forge-ai"}


@router.post("/internal/v1/document-processing", dependencies=[Depends(verify_internal_token)])
async def process_document(req: DocumentProcessingRequest):
    """Parses uploaded document bytes (PDF, DOCX, XLSX, CSV, TXT) preserving page references."""
    if not req.contentBase64:
        return {
            "documentId": req.documentId,
            "documentVersionId": req.documentVersionId,
            "status": "FAILED",
            "pageCount": 0,
            "extractedText": "",
            "pages": [],
            "warnings": ["No document bytes provided to AI processor."],
        }
    raw_bytes = decode_base64_payload(req.contentBase64)
    parsed = parse_document_bytes(req.fileName, req.mimeType, raw_bytes)
    return {
        "documentId": req.documentId,
        "documentVersionId": req.documentVersionId,
        "status": "READY",
        "pageCount": parsed.page_count,
        "extractedText": parsed.extracted_text,
        "pages": [
            {"page": p.page, "section": p.section, "text": p.text}
            for p in parsed.pages
        ],
        "warnings": parsed.warnings,
    }


@router.post("/internal/v1/objective-executions", dependencies=[Depends(verify_internal_token)])
async def execute_objective(req: ObjectiveExecutionRequest):
    final_state = await run_objective_workflow(req)
    return {
        "objectiveId": req.objectiveId,
        "executionId": req.executionId,
        "status": final_state.get("status", "AWAITING_HUMAN_REVIEW"),
        "plan": final_state.get("plan"),
        "agentResults": final_state.get("agent_results", []),
        "synthesis": final_state.get("synthesis", {}),
        "verificationSummary": final_state.get("verification_summary", {}),
        "totalUsage": final_state.get("total_usage", {"inputTokens": 0, "outputTokens": 0, "estimatedCostUsd": 0.0}),
    }


@router.post("/internal/v1/objective-executions/{execution_id}/resume", dependencies=[Depends(verify_internal_token)])
async def resume_objective(execution_id: str, invalidated_task_keys: list[str] | None = None):
    if invalidated_task_keys:
        final_state = await resume_with_updated_inputs(execution_id, invalidated_task_keys=invalidated_task_keys)
    else:
        final_state = await resume_objective_workflow(execution_id)
    return {
        "executionId": execution_id,
        "status": final_state.get("status", "AWAITING_HUMAN_REVIEW"),
        "plan": final_state.get("plan"),
        "agentResults": final_state.get("agent_results", []),
        "synthesis": final_state.get("synthesis", {}),
        "verificationSummary": final_state.get("verification_summary", {}),
        "totalUsage": final_state.get("total_usage", {"inputTokens": 0, "outputTokens": 0, "estimatedCostUsd": 0.0}),
    }


@router.post("/internal/v1/executions/{execution_id}/resume", dependencies=[Depends(verify_internal_token)])
async def resume_execution(execution_id: str, body: ResumeRequest):
    saved = get_checkpoint_store().load(execution_id)
    if not saved:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Execution checkpoint not found")
    saved_req = saved.get("request", {})
    if saved_req.get("organizationId") != body.organizationId or saved_req.get("projectId") != body.projectId:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Scope mismatch for execution resume")

    final_state = await resume_objective_workflow(execution_id)
    return {
        "objectiveId": saved_req.get("objectiveId"),
        "executionId": execution_id,
        "status": final_state.get("status", "AWAITING_HUMAN_REVIEW"),
        "plan": final_state.get("plan"),
        "agentResults": final_state.get("agent_results", []),
        "synthesis": final_state.get("synthesis", {}),
        "verificationSummary": final_state.get("verification_summary", {}),
        "totalUsage": final_state.get("total_usage", {"inputTokens": 0, "outputTokens": 0, "estimatedCostUsd": 0.0}),
    }


@router.post("/internal/v1/objective-executions/{execution_id}/resume", dependencies=[Depends(verify_internal_token)])
async def resume_objective(execution_id: str, invalidated_task_keys: list[str] | None = None):
    if invalidated_task_keys:
        final_state = await resume_with_updated_inputs(execution_id, invalidated_task_keys=invalidated_task_keys)
    else:
        final_state = await resume_objective_workflow(execution_id)
    return {
        "executionId": execution_id,
        "status": final_state.get("status", "AWAITING_HUMAN_REVIEW"),
        "plan": final_state.get("plan"),
        "agentResults": final_state.get("agent_results", []),
        "synthesis": final_state.get("synthesis", {}),
        "verificationSummary": final_state.get("verification_summary", {}),
        "totalUsage": final_state.get("total_usage", {"inputTokens": 0, "outputTokens": 0, "estimatedCostUsd": 0.0}),
    }


@router.get("/internal/v1/executions/{execution_id}", dependencies=[Depends(verify_internal_token)])
async def get_execution_status(execution_id: str):
    saved = get_checkpoint_store().load(execution_id)
    if not saved:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Execution checkpoint not found")
    return {
        "executionId": execution_id,
        "status": saved.get("status"),
        "completedTaskKeys": saved.get("completed_task_keys", []),
    }
