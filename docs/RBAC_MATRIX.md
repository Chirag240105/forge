# Forge RBAC Matrix & Tenant Isolation

Forge enforces Role-Based Access Control (RBAC) and strict organization-level tenant isolation on all `/v1/*` endpoints in `apps/api`.

## Roles

| Capability | Org Admin | Project Manager | Procurement Manager | Technical Engineer | Viewer |
|---|:---:|:---:|:---:|:---:|:---:|
| Manage organization & invite/deactivate users | ✅ | ❌ | ❌ | ❌ | ❌ |
| Create / edit projects & schedules | ✅ | ✅ | ❌ | ❌ | ❌ |
| Manage procurement packages, vendors & bids | ✅ | ✅ | ✅ | ❌ | ❌ |
| Upload technical submittals & review compliance | ✅ | ✅ | ✅ | ✅ | ❌ |
| Execute AI Conductor objectives | ✅ | ✅ | ✅ | ❌ | ❌ |
| Approve / reject procurement recommendations | ✅ | ✅ | ❌ | ❌ | ❌ |
| View authorized projects, findings & reports | ✅ | ✅ | ✅ | ✅ | ✅ |

## Enforcement
- Every database query in `apps/api` and `apps/ai` scopes by `organizationId` and `projectId`.
- S3 object keys are prefixed with `org/<organizationId>/project/<projectId>/...` and presigned URLs are only issued after backend RBAC verification.
- Cross-tenant access is explicitly tested in `apps/api/tests/integration/vertical-slice-and-isolation.test.ts`.
