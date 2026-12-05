import type { Db } from "mongodb";

/**
 * Creates all required MongoDB indexes idempotently.
 * Every tenant-owned collection indexes organizationId first to support
 * strict tenant isolation and efficient compound queries.
 */
export async function ensureDatabaseIndexes(db: Db): Promise<void> {
  // Drop the earlier sparse version first. This fails harmlessly when it is not there.
  await db.collection("objectives").dropIndex("uniq_obj_org_idempotency").catch((error) => {
    if (error?.codeName !== "IndexNotFound" && error?.codeName !== "NamespaceNotFound") throw error;
  });

  await Promise.all([
    // 1. organizations
    db.collection("organizations").createIndexes([
      { key: { slug: 1 }, unique: true, name: "uniq_org_slug" },
      { key: { status: 1 }, name: "idx_org_status" },
    ]),

    // 2. users
    db.collection("users").createIndexes([
      { key: { email: 1 }, unique: true, name: "uniq_user_email" },
      { key: { status: 1 }, name: "idx_user_status" },
    ]),

    // 3. memberships
    db.collection("memberships").createIndexes([
      { key: { organizationId: 1, userId: 1 }, unique: true, name: "uniq_membership_org_user" },
      { key: { userId: 1, status: 1 }, name: "idx_membership_user_status" },
      { key: { organizationId: 1, role: 1 }, name: "idx_membership_org_role" },
    ]),

    // 4. projects
    db.collection("projects").createIndexes([
      { key: { organizationId: 1, status: 1, updatedAt: -1 }, name: "idx_project_org_status_updated" },
      { key: { organizationId: 1, code: 1 }, unique: true, name: "uniq_project_org_code" },
    ]),

    // 5. procurementPackages
    db.collection("procurementPackages").createIndexes([
      { key: { organizationId: 1, projectId: 1, status: 1 }, name: "idx_pkg_org_proj_status" },
      { key: { organizationId: 1, projectId: 1, createdAt: -1 }, name: "idx_pkg_org_proj_created" },
    ]),

    // 6. vendors
    db.collection("vendors").createIndexes([
      { key: { organizationId: 1, name: 1 }, name: "idx_vendor_org_name" },
      { key: { organizationId: 1, qualificationStatus: 1 }, name: "idx_vendor_org_qual" },
    ]),

    // 7. bids & bidLineItems
    db.collection("bids").createIndexes([
      { key: { organizationId: 1, projectId: 1, packageId: 1, vendorId: 1 }, name: "idx_bid_org_proj_pkg_vendor" },
      { key: { organizationId: 1, packageId: 1, status: 1 }, name: "idx_bid_org_pkg_status" },
    ]),
    db.collection("bidLineItems").createIndexes([
      { key: { organizationId: 1, bidId: 1 }, name: "idx_bid_line_org_bid" },
      { key: { organizationId: 1, packageId: 1 }, name: "idx_bid_line_org_pkg" },
    ]),

    // 8. documents & documentVersions
    db.collection("documents").createIndexes([
      { key: { organizationId: 1, projectId: 1, packageId: 1 }, name: "idx_doc_org_proj_pkg" },
      { key: { organizationId: 1, projectId: 1, documentType: 1 }, name: "idx_doc_org_proj_type" },
    ]),
    db.collection("documentVersions").createIndexes([
      { key: { documentId: 1, version: 1 }, unique: true, name: "uniq_docver_doc_ver" },
      { key: { organizationId: 1, projectId: 1, documentId: 1, version: -1 }, name: "idx_docver_org_proj_doc" },
      { key: { organizationId: 1, processingStatus: 1 }, name: "idx_docver_org_proc_status" },
    ]),

    // 9. extractedArtifacts
    db.collection("extractedArtifacts").createIndexes([
      { key: { organizationId: 1, projectId: 1, documentVersionId: 1 }, name: "idx_artifact_org_proj_docver" },
      { key: { organizationId: 1, status: 1 }, name: "idx_artifact_org_status" },
    ]),

    // 10. objectives
    db.collection("objectives").createIndexes([
      { key: { organizationId: 1, projectId: 1, status: 1, createdAt: -1 }, name: "idx_obj_org_proj_status_created" },
      {
        key: { organizationId: 1, idempotencyKey: 1 },
        unique: true,
        // Partial, not sparse: a sparse compound index still holds documents without a key, so
        // the second objective in an organisation collided with the first.
        partialFilterExpression: { idempotencyKey: { $exists: true } },
        name: "uniq_obj_org_idempotency_key",
      },
    ]),

    // 11. tasks
    db.collection("tasks").createIndexes([
      { key: { objectiveId: 1, taskKey: 1 }, unique: true, name: "uniq_task_obj_key" },
      { key: { organizationId: 1, objectiveId: 1, status: 1 }, name: "idx_task_org_obj_status" },
    ]),

    // 12. agentRuns
    db.collection("agentRuns").createIndexes([
      { key: { organizationId: 1, objectiveId: 1, taskId: 1, attempt: -1 }, name: "idx_run_org_obj_task" },
      { key: { organizationId: 1, status: 1, startedAt: -1 }, name: "idx_run_org_status_started" },
    ]),

    // 13. findings & evidenceReferences
    db.collection("findings").createIndexes([
      { key: { organizationId: 1, objectiveId: 1, category: 1 }, name: "idx_finding_org_obj_cat" },
      { key: { organizationId: 1, objectiveId: 1, verificationStatus: 1 }, name: "idx_finding_org_obj_verif" },
    ]),
    db.collection("evidenceReferences").createIndexes([
      { key: { organizationId: 1, objectiveId: 1, findingId: 1 }, name: "idx_evref_org_obj_finding" },
      { key: { organizationId: 1, documentId: 1, documentVersionId: 1 }, name: "idx_evref_org_doc_ver" },
    ]),

    // 14. approvals
    db.collection("approvals").createIndexes([
      { key: { organizationId: 1, status: 1, requestedAt: -1 }, name: "idx_approval_org_status_req" },
      { key: { organizationId: 1, objectiveId: 1, requestedAt: -1 }, name: "idx_approval_org_obj_req" },
    ]),

    // 15. reports
    db.collection("reports").createIndexes([
      { key: { organizationId: 1, objectiveId: 1, version: -1 }, name: "idx_report_org_obj_ver" },
      { key: { objectiveId: 1, version: 1 }, unique: true, name: "uniq_report_obj_ver" },
    ]),

    // 16. auditLogs (append-only)
    db.collection("auditLogs").createIndexes([
      { key: { organizationId: 1, createdAt: -1 }, name: "idx_audit_org_created" },
      { key: { organizationId: 1, resourceType: 1, resourceId: 1, createdAt: -1 }, name: "idx_audit_org_res_created" },
    ]),

    // 17. jobQueue (durable MongoDB-backed task dispatch)
    db.collection("jobQueue").createIndexes([
      { key: { status: 1, nextRunAt: 1, leaseExpiresAt: 1 }, name: "idx_job_dispatch" },
      { key: { idempotencyKey: 1 }, unique: true, name: "uniq_job_idempotency" },
      { key: { organizationId: 1, objectiveId: 1 }, name: "idx_job_org_obj" },
    ]),
  ]);
}
