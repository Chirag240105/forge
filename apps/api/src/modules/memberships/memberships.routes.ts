import argon2 from "argon2";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { authenticate, requireRoles } from "../../common/middleware/auth.js";
import { validateRequest } from "../../common/middleware/validate.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../common/errors/app-error.js";
import { getDb } from "../../database/connection.js";
import type { MembershipDoc, UserDoc } from "../../database/models/documents.js";
import { recordAuditEvent } from "../audit/audit.service.js";

const roleEnum = z.enum([
  "ORG_ADMIN",
  "PROJECT_MANAGER",
  "PROCUREMENT_MANAGER",
  "ENGINEER",
  "APPROVER",
  "VIEWER",
]);

const createMembershipSchema = z.object({
  email: z.string().email(),
  displayName: z.string().min(2).max(100),
  password: z.string().min(8).max(128),
  role: roleEnum,
  projectIds: z.array(z.string()).default([]),
});

const updateMembershipSchema = z.object({
  role: roleEnum.optional(),
  status: z.enum(["ACTIVE", "REVOKED"]).optional(),
  projectIds: z.array(z.string()).optional(),
});

export const membershipsRouter = Router();

membershipsRouter.get(
  "/",
  authenticate,
  requireRoles("ORG_ADMIN", "PROJECT_MANAGER"),
  async (req, res) => {
    const db = getDb();
    const items = await db
      .collection<MembershipDoc>("memberships")
      .find({ organizationId: req.principal!.organizationId })
      .toArray();
    res.json({ items });
  },
);

membershipsRouter.post(
  "/",
  authenticate,
  requireRoles("ORG_ADMIN"),
  validateRequest({ body: createMembershipSchema }),
  async (req, res) => {
    const db = getDb();
    const principal = req.principal!;
    const email = req.body.email.trim().toLowerCase();
    const now = new Date();

    let user = await db.collection<UserDoc>("users").findOne({ email });
    if (!user) {
      const userId = new ObjectId();
      const passwordHash = await argon2.hash(req.body.password, { type: argon2.argon2id });
      const newUser: UserDoc = {
        _id: userId,
        email,
        displayName: req.body.displayName.trim(),
        passwordHash,
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now,
      };
      await db.collection<UserDoc>("users").insertOne(newUser);
      user = newUser;
    }

    const existingMembership = await db.collection<MembershipDoc>("memberships").findOne({
      organizationId: principal.organizationId,
      userId: user._id,
    });
    if (existingMembership) {
      throw new ConflictError("User is already a member of this organization");
    }

    const projectObjectIds = (req.body.projectIds as string[]).map((id) => {
      if (!ObjectId.isValid(id)) {
        throw new BadRequestError(`Invalid projectId: ${id}`);
      }
      return new ObjectId(id);
    });

    const membership: MembershipDoc = {
      _id: new ObjectId(),
      organizationId: principal.organizationId,
      userId: user._id,
      role: req.body.role,
      projectIds: projectObjectIds,
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    };

    await db.collection<MembershipDoc>("memberships").insertOne(membership);

    await recordAuditEvent({
      organizationId: principal.organizationId,
      actorType: "USER",
      actorId: principal.userId.toHexString(),
      action: "MEMBERSHIP_CREATED",
      resourceType: "MEMBERSHIP",
      resourceId: membership._id.toHexString(),
      correlationId: req.correlationId,
      metadata: { targetUserId: user._id.toHexString(), role: membership.role },
    });

    res.status(201).json(membership);
  },
);

membershipsRouter.patch(
  "/:membershipId",
  authenticate,
  requireRoles("ORG_ADMIN"),
  validateRequest({ body: updateMembershipSchema }),
  async (req, res) => {
    const db = getDb();
    const principal = req.principal!;
    const membershipId = req.params.membershipId as string;
    if (!ObjectId.isValid(membershipId)) {
      throw new BadRequestError("Invalid membershipId");
    }

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (req.body.role) updates.role = req.body.role;
    if (req.body.status) updates.status = req.body.status;
    if (req.body.projectIds) {
      updates.projectIds = (req.body.projectIds as string[]).map((id) => {
        if (!ObjectId.isValid(id)) throw new BadRequestError(`Invalid projectId: ${id}`);
        return new ObjectId(id);
      });
    }

    const updated = await db.collection<MembershipDoc>("memberships").findOneAndUpdate(
      { _id: new ObjectId(membershipId), organizationId: principal.organizationId },
      { $set: updates },
      { returnDocument: "after" },
    );
    if (!updated) {
      throw new NotFoundError("Membership not found");
    }

    await recordAuditEvent({
      organizationId: principal.organizationId,
      actorType: "USER",
      actorId: principal.userId.toHexString(),
      action: "MEMBERSHIP_UPDATED",
      resourceType: "MEMBERSHIP",
      resourceId: membershipId,
      correlationId: req.correlationId,
      metadata: updates,
    });

    res.json(updated);
  },
);
