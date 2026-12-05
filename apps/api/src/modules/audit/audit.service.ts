import { ObjectId } from "mongodb";
import { getDb } from "../../database/connection.js";
import type { AuditLogDoc } from "../../database/models/documents.js";
import type { AuthenticatedPrincipal, PaginatedResult } from "../../common/types/domain.js";

export interface RecordAuditParams {
  organizationId: ObjectId;
  actorType: "USER" | "SYSTEM" | "SERVICE";
  actorId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  projectId?: ObjectId | null;
  correlationId: string;
  metadata?: Record<string, unknown>;
}

/**
 * Appends an immutable audit event to the auditLogs collection.
 * Used to trace security-sensitive actions, state transitions, and human approvals.
 */
export async function recordAuditEvent(params: RecordAuditParams): Promise<void> {
  const db = getDb();
  const doc: Omit<AuditLogDoc, "_id"> = {
    organizationId: params.organizationId,
    actorType: params.actorType,
    actorId: params.actorId,
    action: params.action,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    projectId: params.projectId ?? null,
    correlationId: params.correlationId,
    metadata: params.metadata ?? {},
    createdAt: new Date(),
  };
  await db.collection<AuditLogDoc>("auditLogs").insertOne(doc as AuditLogDoc);
}

export async function listAuditLogs(
  principal: AuthenticatedPrincipal,
  filters: {
    resourceType?: string;
    resourceId?: string;
    projectId?: string;
    page: number;
    limit: number;
  },
): Promise<PaginatedResult<AuditLogDoc>> {
  const db = getDb();
  const query: Record<string, unknown> = {
    organizationId: principal.organizationId,
  };
  if (filters.resourceType) {
    query.resourceType = filters.resourceType;
  }
  if (filters.resourceId) {
    query.resourceId = filters.resourceId;
  }
  if (filters.projectId && ObjectId.isValid(filters.projectId)) {
    query.projectId = new ObjectId(filters.projectId);
  }

  const col = db.collection<AuditLogDoc>("auditLogs");
  const skip = (filters.page - 1) * filters.limit;
  const [items, total] = await Promise.all([
    col.find(query).sort({ createdAt: -1 }).skip(skip).limit(filters.limit).toArray(),
    col.countDocuments(query),
  ]);

  return {
    items,
    total,
    page: filters.page,
    limit: filters.limit,
    totalPages: Math.max(1, Math.ceil(total / filters.limit)),
  };
}
