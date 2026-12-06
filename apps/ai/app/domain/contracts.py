from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field
from app.domain.enums import (
    AgentStatus,
    AgentType,
    AssessmentType,
    EvidenceSourceType,
    FindingCategory,
    SeverityType,
)


class EvidenceReference(BaseModel):
    model_config = ConfigDict(extra="forbid")

    documentId: str = Field(min_length=1)
    documentVersionId: str = Field(min_length=1)
    page: int | None = Field(default=None, ge=1)
    section: str | None = None
    table: str | None = None
    row: int | None = Field(default=None, ge=0)
    span: str | None = None
    excerpt: str = Field(min_length=1, max_length=2000)
    sourceType: EvidenceSourceType
    extractionProvenance: str | None = None
    checksum: str | None = None


class Finding(BaseModel):
    model_config = ConfigDict(extra="forbid")

    findingId: str = Field(min_length=1)
    category: FindingCategory
    subject: str = Field(min_length=1)
    claim: str = Field(min_length=1)
    assessment: AssessmentType
    severity: SeverityType
    confidence: float = Field(ge=0.0, le=1.0)
    evidence: list[EvidenceReference] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    isInference: bool = False
    requiresHumanReview: bool
    metadata: dict[str, Any] = Field(default_factory=dict)


class ExecutionMetadata(BaseModel):
    model_config = ConfigDict(extra="forbid")

    provider: str
    model: str
    promptVersion: str
    durationMs: int = Field(ge=0)
    inputTokens: int = Field(ge=0)
    outputTokens: int = Field(ge=0)
    estimatedCostUsd: float = Field(ge=0.0)


class AgentResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schemaVersion: Literal["1.0"] = "1.0"
    taskId: str = Field(min_length=1)
    objectiveId: str = Field(min_length=1)
    projectId: str = Field(min_length=1)
    packageId: str = Field(min_length=1)
    agentId: AgentType
    agentVersion: str = "1.0.0"
    status: AgentStatus
    summary: str
    findings: list[Finding] = Field(default_factory=list)
    structuredData: dict[str, Any] = Field(default_factory=dict)
    warnings: list[str] = Field(default_factory=list)
    unknowns: list[str] = Field(default_factory=list)
    requiresHumanReview: bool = True
    executionMetadata: ExecutionMetadata


class PlannedTask(BaseModel):
    model_config = ConfigDict(extra="forbid")

    taskKey: str = Field(min_length=1)
    agentType: AgentType
    description: str = Field(min_length=1)
    rationale: str = ""
    inputs: dict[str, Any] = Field(default_factory=dict)
    dependsOn: list[str] = Field(default_factory=list)
    acceptanceCriteria: list[str] = Field(default_factory=list)
    maxTokens: int = Field(default=8000, ge=500, le=100000)
    maxCostUsd: float = Field(default=0.25, ge=0.0, le=10.0)
    maxAttempts: int = Field(default=2, ge=1, le=5)


class ExecutionPlan(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schemaVersion: Literal["1.0"] = "1.0"
    objectiveId: str = Field(min_length=1)
    maxParallel: int = Field(default=3, ge=1, le=6)
    totalBudgetUsd: float = Field(default=1.5, ge=0.0, le=25.0)
    tasks: list[PlannedTask] = Field(min_length=1, max_length=12)


class AuthorizedDocumentInput(BaseModel):
    documentId: str
    documentVersionId: str
    name: str
    documentType: str
    vendorId: str | None = None
    extractedText: str | None = None
    pages: list[dict[str, Any]] = Field(default_factory=list)


class ObjectiveExecutionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schemaVersion: Literal["1.0"] = "1.0"
    correlationId: str = Field(min_length=1)
    organizationId: str = Field(min_length=1)
    projectId: str = Field(min_length=1)
    packageId: str = Field(min_length=1)
    objectiveId: str = Field(min_length=1)
    executionId: str = Field(min_length=1)
    rawRequest: str = Field(min_length=5)
    constraints: dict[str, Any] = Field(default_factory=dict)
    packageContext: dict[str, Any] = Field(default_factory=dict)
    authorizedDocuments: list[AuthorizedDocumentInput] = Field(default_factory=list)
    bids: list[dict[str, Any]] = Field(default_factory=list)
