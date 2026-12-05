import argon2 from "argon2";
import { ObjectId } from "mongodb";
import { getDb } from "../../database/connection.js";
import type { MembershipDoc, OrganizationDoc, UserDoc } from "../../database/models/documents.js";
import { ConflictError, UnauthorizedError } from "../../common/errors/app-error.js";
import { signAccessToken } from "../../common/middleware/auth.js";
import { recordAuditEvent } from "../audit/audit.service.js";

/**
 * Registers a new tenant organization, its initial admin user (Argon2id password hash),
 * and an active ORG_ADMIN membership, returning a signed JWT access token.
 */
export async function registerOrganizationAndAdmin(params: {
  organizationName: string;
  organizationSlug: string;
  email: string;
  displayName: string;
  password: string;
  correlationId: string;
}) {
  const db = getDb();
  const normalizedEmail = params.email.trim().toLowerCase();
  const normalizedSlug = params.organizationSlug.trim().toLowerCase();

  const existingOrg = await db
    .collection<OrganizationDoc>("organizations")
    .findOne({ slug: normalizedSlug });
  if (existingOrg) {
    throw new ConflictError("Organization slug already exists");
  }

  const existingUser = await db.collection<UserDoc>("users").findOne({ email: normalizedEmail });
  if (existingUser) {
    throw new ConflictError("Email is already registered");
  }

  const now = new Date();
  const orgId = new ObjectId();
  const userId = new ObjectId();
  const membershipId = new ObjectId();

  const passwordHash = await argon2.hash(params.password, { type: argon2.argon2id });

  const orgDoc: OrganizationDoc = {
    _id: orgId,
    name: params.organizationName.trim(),
    slug: normalizedSlug,
    status: "ACTIVE",
    plan: "DEVELOPMENT",
    settings: {
      defaultCurrency: "USD",
      timezone: "UTC",
      retentionDays: 365,
    },
    createdAt: now,
    updatedAt: now,
  };

  const userDoc: UserDoc = {
    _id: userId,
    email: normalizedEmail,
    displayName: params.displayName.trim(),
    passwordHash,
    status: "ACTIVE",
    createdAt: now,
    updatedAt: now,
  };

  const membershipDoc: MembershipDoc = {
    _id: membershipId,
    organizationId: orgId,
    userId,
    role: "ORG_ADMIN",
    projectIds: [],
    status: "ACTIVE",
    createdAt: now,
    updatedAt: now,
  };

  await db.collection<OrganizationDoc>("organizations").insertOne(orgDoc);
  await db.collection<UserDoc>("users").insertOne(userDoc);
  await db.collection<MembershipDoc>("memberships").insertOne(membershipDoc);

  await recordAuditEvent({
    organizationId: orgId,
    actorType: "USER",
    actorId: userId.toHexString(),
    action: "ORGANIZATION_REGISTERED",
    resourceType: "ORGANIZATION",
    resourceId: orgId.toHexString(),
    correlationId: params.correlationId,
    metadata: { email: normalizedEmail, slug: normalizedSlug },
  });

  const accessToken = await signAccessToken({
    userId: userId.toHexString(),
    organizationId: orgId.toHexString(),
    email: normalizedEmail,
  });

  return {
    accessToken,
    user: {
      id: userId.toHexString(),
      email: normalizedEmail,
      displayName: userDoc.displayName,
    },
    organization: {
      id: orgId.toHexString(),
      name: orgDoc.name,
      slug: orgDoc.slug,
    },
    role: membershipDoc.role,
  };
}

export async function loginUser(params: {
  email: string;
  password: string;
  organizationSlug?: string;
  correlationId: string;
}) {
  const db = getDb();
  const normalizedEmail = params.email.trim().toLowerCase();

  const user = await db.collection<UserDoc>("users").findOne({ email: normalizedEmail });
  if (!user || user.status !== "ACTIVE") {
    throw new UnauthorizedError("Invalid email or password");
  }

  const valid = await argon2.verify(user.passwordHash, params.password);
  if (!valid) {
    throw new UnauthorizedError("Invalid email or password");
  }

  let membership: MembershipDoc | null = null;
  if (params.organizationSlug) {
    const org = await db
      .collection<OrganizationDoc>("organizations")
      .findOne({ slug: params.organizationSlug.trim().toLowerCase(), status: "ACTIVE" });
    if (!org) {
      throw new UnauthorizedError("Organization not found or inactive");
    }
    membership = await db.collection<MembershipDoc>("memberships").findOne({
      organizationId: org._id,
      userId: user._id,
      status: "ACTIVE",
    });
  } else {
    membership = await db.collection<MembershipDoc>("memberships").findOne({
      userId: user._id,
      status: "ACTIVE",
    });
  }

  if (!membership) {
    throw new UnauthorizedError("No active organization membership found");
  }

  const accessToken = await signAccessToken({
    userId: user._id.toHexString(),
    organizationId: membership.organizationId.toHexString(),
    email: user.email,
  });

  await recordAuditEvent({
    organizationId: membership.organizationId,
    actorType: "USER",
    actorId: user._id.toHexString(),
    action: "USER_LOGGED_IN",
    resourceType: "USER",
    resourceId: user._id.toHexString(),
    correlationId: params.correlationId,
  });

  return {
    accessToken,
    user: {
      id: user._id.toHexString(),
      email: user.email,
      displayName: user.displayName,
    },
    organizationId: membership.organizationId.toHexString(),
    role: membership.role,
  };
}
