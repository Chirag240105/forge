export interface Project { _id: string; name: string; code: string; description: string; status: string; location?: { country?: string; region?: string } }
export interface Package { _id: string; projectId: string; name: string; scope: string; currency: string; status: string; requiredOnSiteDate?: string | null; evaluationCriteria: { key: string; weight: number }[] }
export interface Vendor { _id: string; name: string; certifications: string[]; qualificationStatus: string }
export interface ForgeDocument { _id: string; name: string; documentType: string; packageId?: string | null; vendorId?: string | null; currentVersionId?: string | null; createdAt: string }
export interface Bid { _id: string; vendorId: string; currency: string; quotedTotal: string; paymentTerms?: string; validityDays?: number; leadTimeWeeks?: number; exclusions: string[]; assumptions: string[] }
export interface Objective {
  _id: string; projectId: string; packageId: string; title: string; rawRequest: string; status: string; createdAt: string;
  synthesis?: { warnings?: string[]; unknowns?: string[]; conflicts?: unknown[] };
  verificationSummary?: { verifiedCount: number; rejectedCount: number; needsHumanReviewCount: number };
}
export interface DocumentVersion { _id: string; version: number; processingStatus: string; errorMessage?: string | null; sizeBytes: number }
export interface Task { _id: string; taskKey: string; agentType: string; description: string; dependsOn: string[] }
export interface AgentRun { _id: string; taskId: string; agentId: string; status: string; modelProvider: string; modelName: string; durationMs: number; usage: { inputTokens: number; outputTokens: number; estimatedCostUsd: number } }
export interface Execution { objectiveId: string; status: string; tasks: Task[]; agentRuns: AgentRun[] }
export interface Evidence { documentId: string; documentVersionId: string; page?: number | null; section?: string | null; excerpt: string; sourceType: string }
export type Severity = "INFO" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type Assessment = "COMPLIANT" | "NON_COMPLIANT" | "PARTIALLY_COMPLIANT" | "UNKNOWN" | "NOT_APPLICABLE";
export interface Finding { _id: string; category: string; subject: string; claim: string; assessment: Assessment; severity: Severity; confidence: number; limitations: string[]; evidenceRefs: Evidence[]; verificationStatus: string; requiresHumanReview: boolean }
export interface Approval { _id: string; objectiveId: string; status: string; comments?: string | null; decidedAt?: string | null }
export interface Report { _id: string; version: number; status: string; generatedAt: string }
export interface AuditEntry { _id: string; action: string; actorType: string; resourceType: string; createdAt: string; correlationId: string }
export interface Items<T> { items: T[] }
