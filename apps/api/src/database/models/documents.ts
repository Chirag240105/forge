import type { ObjectId } from "mongodb";
import type {
  AgentType,
  ApprovalStatus,
  AssessmentType,
  BidStatus,
  DocumentType,
  EvidenceSourceType,
  MembershipStatus,
  ObjectiveStatus,
  OrganizationStatus,
  PackageStatus,
  ProcessingStatus,
  ProjectStatus,
  Role,
  SeverityType,
  TaskStatus,
  VendorQualificationStatus,
} from "../../common/types/domain.js";

export interface OrganizationDoc {
  _id: ObjectId;
  name: string;
  slug: string;
  status: OrganizationStatus;
  plan: "DEVELOPMENT" | "STANDARD" | "ENTERPRISE";
  settings: {
    defaultCurrency: string;
    timezone: string;
    retentionDays: number;
  };
  createdAt: Date;
  updatedAt: Date;
}

export interface UserDoc {
  _id: ObjectId;
  email: string;
  displayName: string;
  passwordHash: string;
  status: "ACTIVE" | "DISABLED";
  createdAt: Date;
  updatedAt: Date;
}

export interface MembershipDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  userId: ObjectId;
  role: Role;
  projectIds: ObjectId[]; // Empty means all org projects for ORG_ADMIN; scoped otherwise when non-empty
  status: MembershipStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  name: string;
  code: string;
  description: string;
  location?: { country?: string; region?: string };
  status: ProjectStatus;
  createdBy: ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface EvaluationCriterion {
  key: string;
  weight: number;
}

export interface ProcurementPackageDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  projectId: ObjectId;
  name: string;
  packageType: string;
  scope: string;
  currency: string;
  requiredOnSiteDate?: Date | null;
  evaluationCriteria: EvaluationCriterion[];
  status: PackageStatus;
  createdBy: ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface VendorDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  name: string;
  aliases: string[];
  contactEmail?: string;
  certifications: string[];
  qualificationStatus: VendorQualificationStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface BidDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  projectId: ObjectId;
  packageId: ObjectId;
  vendorId: ObjectId;
  documentVersionIds: ObjectId[];
  currency: string;
  quotedTotal: string; // Decimal string
  normalizedTotal?: string; // Decimal string
  paymentTerms?: string;
  validityDays?: number;
  leadTimeWeeks?: number;
  inclusions: string[];
  exclusions: string[];
  assumptions: string[];
  submittedAt: Date;
  status: BidStatus;
  normalizationStatus: "PENDING" | "NORMALIZED" | "REVIEW_REQUIRED";
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface BidLineItemDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  projectId: ObjectId;
  packageId: ObjectId;
  bidId: ObjectId;
  description: string;
  quantity: string; // Decimal string
  unit: string;
  unitPrice: string; // Decimal string
  totalPrice: string; // Decimal string
  currency: string;
  inclusions: string[];
  exclusions: string[];
  sourceRefs: EvidenceRefSubdoc[];
  normalizationStatus: "PENDING" | "NORMALIZED" | "REVIEW_REQUIRED";
  createdAt: Date;
}

export interface DocumentDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  projectId: ObjectId;
  packageId?: ObjectId | null;
  vendorId?: ObjectId | null;
  name: string;
  documentType: DocumentType;
  currentVersionId?: ObjectId | null;
  createdBy: ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface DocumentVersionDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  projectId: ObjectId;
  documentId: ObjectId;
  version: number;
  s3: {
    bucket: string;
    key: string;
  };
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  processingStatus: ProcessingStatus;
  extractionVersion: string;
  errorMessage?: string | null;
  uploadedBy: ObjectId;
  uploadedAt: Date;
  processedAt?: Date | null;
}

export interface ExtractedArtifactDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  projectId: ObjectId;
  documentId: ObjectId;
  documentVersionId: ObjectId;
  artifactType: "LAYOUT_EXTRACTION" | "CHUNKS" | "TABLES";
  s3Key?: string | null;
  extractedText?: string | null; // Bounded summary/text for local/MVP search
  pages: Array<{
    page: number;
    section?: string;
    text: string;
  }>;
  status: "READY" | "FAILED";
  pageCount: number;
  createdAt: Date;
}

export interface ObjectiveDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  projectId: ObjectId;
  packageId: ObjectId;
  createdBy: ObjectId;
  title: string;
  rawRequest: string;
  constraints: Record<string, unknown>;
  normalizedObjective?: {
    goal: string;
    constraints: string[];
    acceptanceCriteria: string[];
    missingInformation: string[];
  } | null;
  status: ObjectiveStatus;
  executionId: string;
  idempotencyKey?: string;
  // What the run reported, kept so warnings and open questions survive a reload.
  synthesis?: Record<string, unknown>;
  verificationSummary?: {
    verifiedCount: number;
    rejectedCount: number;
    needsHumanReviewCount: number;
    conflicts: Array<Record<string, unknown>>;
  };
  totalUsage?: { inputTokens: number; outputTokens: number; estimatedCostUsd: number };
  version: number; // Optimistic concurrency
  schemaVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface TaskDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  projectId: ObjectId;
  objectiveId: ObjectId;
  taskKey: string;
  agentType: AgentType;
  description: string;
  dependsOn: string[];
  acceptanceCriteria: string[];
  status: TaskStatus;
  attempt: number;
  maxAttempts: number;
  budget: { maxTokens: number; maxCostUsd: number };
  lastError?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AgentRunDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  projectId: ObjectId;
  objectiveId: ObjectId;
  taskId: ObjectId;
  agentId: AgentType;
  status: "RUNNING" | "SUCCEEDED" | "PARTIAL" | "FAILED";
  attempt: number;
  modelProvider: string;
  modelName: string;
  promptVersion: string;
  inputHash: string;
  outputArtifactRef?: string | null;
  usage: {
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
  };
  durationMs: number;
  errorMessage?: string | null;
  startedAt: Date;
  completedAt?: Date | null;
}

export interface EvidenceRefSubdoc {
  documentId: ObjectId;
  documentVersionId: ObjectId;
  page?: number | null;
  section?: string | null;
  table?: string | null;
  row?: number | null;
  excerpt: string;
  sourceType: EvidenceSourceType;
}

export interface FindingDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  projectId: ObjectId;
  objectiveId: ObjectId;
  taskId?: ObjectId | null;
  agentRunId?: ObjectId | null;
  category: string;
  subject: string;
  claim: string;
  assessment: AssessmentType;
  severity: SeverityType;
  confidence: number;
  limitations: string[];
  evidenceRefs: EvidenceRefSubdoc[];
  verificationStatus: "PENDING" | "VERIFIED" | "REJECTED" | "NEEDS_HUMAN_REVIEW";
  verificationNotes?: string | null;
  requiresHumanReview: boolean;
  createdAt: Date;
}

export interface EvidenceReferenceDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  projectId: ObjectId;
  objectiveId: ObjectId;
  findingId: ObjectId;
  documentId: ObjectId;
  documentVersionId: ObjectId;
  page?: number | null;
  section?: string | null;
  excerpt: string;
  sourceType: EvidenceSourceType;
  verified: boolean;
  createdAt: Date;
}

export interface ApprovalDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  projectId: ObjectId;
  objectiveId: ObjectId;
  reportId?: ObjectId | null;
  approvalType: "RECOMMENDATION_REVIEW" | "EXCEPTION_ACCEPTANCE";
  status: ApprovalStatus;
  requestedFromRole: Role;
  decision?: "APPROVED" | "REJECTED" | "CHANGES_REQUESTED" | null;
  comments?: string | null;
  requestedBy: ObjectId;
  requestedAt: Date;
  decidedBy?: ObjectId | null;
  decidedAt?: Date | null;
  version: number;
}

export interface ReportDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  projectId: ObjectId;
  objectiveId: ObjectId;
  version: number;
  status: "GENERATING" | "READY" | "FAILED";
  s3Key: string;
  contentHash: string;
  summaryPayload: Record<string, unknown>;
  generatedAt: Date;
  generatedBy: "SYSTEM" | ObjectId;
}

export interface AuditLogDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  actorType: "USER" | "SYSTEM" | "SERVICE";
  actorId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  projectId?: ObjectId | null;
  correlationId: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

export interface JobQueueDoc {
  _id: ObjectId;
  organizationId: ObjectId;
  projectId: ObjectId;
  objectiveId?: ObjectId | null;
  jobType: "PROCESS_DOCUMENT" | "EXECUTE_OBJECTIVE" | "RESUME_OBJECTIVE";
  payload: Record<string, unknown>;
  status: "QUEUED" | "LEASED" | "COMPLETED" | "FAILED";
  idempotencyKey: string;
  attempt: number;
  maxAttempts: number;
  lockedBy?: string | null;
  leaseExpiresAt?: Date | null;
  nextRunAt: Date;
  lastError?: string | null;
  createdAt: Date;
  updatedAt: Date;
}
