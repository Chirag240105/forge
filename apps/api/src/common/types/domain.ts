import type { ObjectId } from "mongodb";

export type Role =
  | "ORG_ADMIN"
  | "PROJECT_MANAGER"
  | "PROCUREMENT_MANAGER"
  | "ENGINEER"
  | "APPROVER"
  | "VIEWER";

export type OrganizationStatus = "ACTIVE" | "SUSPENDED";
export type MembershipStatus = "ACTIVE" | "INVITED" | "REVOKED";
export type ProjectStatus = "ACTIVE" | "ARCHIVED";
export type PackageStatus = "DRAFT" | "OPEN" | "EVALUATING" | "AWARDED" | "CLOSED";
export type VendorQualificationStatus = "PENDING" | "UNDER_REVIEW" | "QUALIFIED" | "CONDITIONAL" | "REJECTED";
export type BidStatus = "RECEIVED" | "NORMALIZED" | "DISQUALIFIED" | "WITHDRAWN";

export type DocumentType =
  | "TECHNICAL_SPECIFICATION"
  | "BID_SUBMISSION"
  | "DATASHEET"
  | "SCHEDULE"
  | "CLARIFICATION"
  | "CERTIFICATE"
  | "OTHER";

export type ProcessingStatus = "PENDING_UPLOAD" | "QUEUED" | "PROCESSING" | "READY" | "FAILED";

export type ObjectiveStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "INTERPRETING"
  | "AWAITING_CLARIFICATION"
  | "PLANNING"
  | "EXECUTING"
  | "VERIFYING"
  | "AWAITING_HUMAN_REVIEW"
  | "COMPLETED"
  | "PAUSED"
  | "NEEDS_ATTENTION"
  | "FAILED"
  | "CANCELLED";

export type TaskStatus =
  | "PENDING"
  | "QUEUED"
  | "RUNNING"
  | "WAITING_INPUT"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export type AgentType =
  | "DOCUMENT_INTELLIGENCE"
  | "BID_ANALYSIS"
  | "SPECIFICATION_COMPLIANCE"
  | "VENDOR_INTELLIGENCE"
  | "DELIVERY_RISK"
  | "PRODUCT_DISCOVERY";

export type ApprovalStatus = "PENDING" | "APPROVED" | "REJECTED" | "CHANGES_REQUESTED";

export type EvidenceSourceType = "DIRECT" | "DERIVED" | "EXTERNAL" | "USER_PROVIDED";

export type AssessmentType =
  | "COMPLIANT"
  | "NON_COMPLIANT"
  | "PARTIALLY_COMPLIANT"
  | "UNKNOWN"
  | "NOT_APPLICABLE";

export type SeverityType = "INFO" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface AuthenticatedPrincipal {
  userId: ObjectId;
  email: string;
  displayName: string;
  organizationId: ObjectId;
  role: Role;
  projectIds: ObjectId[];
}

export interface PaginationParams {
  page: number;
  limit: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
