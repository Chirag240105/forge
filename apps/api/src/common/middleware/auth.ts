import type { NextFunction, Request, Response } from "express";
import { SignJWT, jwtVerify } from "jose"; // JOSE stands JavaScript Object Signing and Encryption
// used for creating, signing, verifying and decoding JWT tokens.
import { ObjectId } from "mongodb";
import { getEnv } from "../../config/env.js";
import { getDb } from "../../database/connection.js";
import type { MembershipDoc, UserDoc } from "../../database/models/documents.js";
import { ForbiddenError, UnauthorizedError } from "../errors/app-error.js";
import type { AuthenticatedPrincipal, Role } from "../types/domain.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      principal?: AuthenticatedPrincipal;
    }
  }
}

function getJwtKey(): Uint8Array {
  return new TextEncoder().encode(getEnv().JWT_SECRET);
}

/** Signs a short-lived HS256 JWT containing the user's subject ID and default org ID. */
// HS256 Uses the same secret key to sign and verify JWTs, not as secure as RS256 where public/private key pairs are used.
export async function signAccessToken(payload: {
  userId: string;
  organizationId: string;
  email: string;
}): Promise<string> {
  const env = getEnv();
  return new SignJWT({
    orgId: payload.organizationId,
    email: payload.email,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.userId)
    .setIssuedAt()
    .setExpirationTime(env.JWT_EXPIRES_IN)
    .sign(getJwtKey());
}

/**
 * Authenticates the Bearer JWT and resolves the active membership from MongoDB.
 * Security rule: Never trust role or organization claims from the token alone;
 * always verify active membership and role in the database on every request.
 */
export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.header("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new UnauthorizedError("Missing or malformed Authorization header");
  }

  const token = authHeader.slice("Bearer ".length).trim();
  let sub: string;
  let orgIdFromToken: string;

  try {
    const { payload } = await jwtVerify(token, getJwtKey());
    if (!payload.sub || typeof payload.orgId !== "string") {
      throw new UnauthorizedError("Invalid token claims");
    }
    sub = payload.sub;
    orgIdFromToken = payload.orgId;
  } catch {
    throw new UnauthorizedError("Invalid or expired access token");
  }

  if (!ObjectId.isValid(sub) || !ObjectId.isValid(orgIdFromToken)) {
    throw new UnauthorizedError("Invalid token subject or organization identifier");
  }

  // Allow switching active org via header only if the user has an active membership in it.
  const requestedOrgHeader = req.header("x-organization-id");
  const targetOrgIdStr = requestedOrgHeader && ObjectId.isValid(requestedOrgHeader)
    ? requestedOrgHeader
    : orgIdFromToken;

  const userId = new ObjectId(sub);
  const organizationId = new ObjectId(targetOrgIdStr);
  const db = getDb();

  const [user, membership] = await Promise.all([
    db.collection<UserDoc>("users").findOne({ _id: userId, status: "ACTIVE" }),
    db.collection<MembershipDoc>("memberships").findOne({
      organizationId,
      userId,
      status: "ACTIVE",
    }),
  ]);

  if (!user) {
    throw new UnauthorizedError("User account is inactive or does not exist");
  }
  if (!membership) {
    throw new ForbiddenError("No active membership for the requested organization");
  }

  req.principal = {
    userId: user._id,
    email: user.email,
    displayName: user.displayName,
    organizationId: membership.organizationId,
    role: membership.role,
    projectIds: membership.projectIds ?? [],
  };

  next();
}

/** Middleware factory enforcing that the authenticated principal holds one of the allowed roles. */
export function requireRoles(...allowedRoles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const principal = req.principal;
    if (!principal) {
      throw new UnauthorizedError();
    }
    if (!allowedRoles.includes(principal.role)) {
      throw new ForbiddenError(`Role ${principal.role} is not permitted to perform this action`);
    }
    next();
  };
}

/**
 * Checks whether the authenticated principal can access a given projectId.
 * ORG_ADMIN has access to all projects within their organization.
 * Other roles with a non-empty membership.projectIds list are restricted to those projects.
 */
export function assertProjectAccess(principal: AuthenticatedPrincipal, projectId: ObjectId): void {
  if (principal.role === "ORG_ADMIN") {
    return;
  }
  if (principal.projectIds.length > 0 && !principal.projectIds.some((id) => id.equals(projectId))) {
    throw new ForbiddenError("You do not have access to this project");
  }
}
