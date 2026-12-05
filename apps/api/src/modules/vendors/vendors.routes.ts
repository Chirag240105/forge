import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { authenticate, requireRoles } from "../../common/middleware/auth.js";
import { validateRequest } from "../../common/middleware/validate.js";
import { BadRequestError, NotFoundError } from "../../common/errors/app-error.js";
import { getDb } from "../../database/connection.js";
import type { VendorDoc } from "../../database/models/documents.js";

const createVendorSchema = z.object({
  name: z.string().min(2).max(150),
  aliases: z.array(z.string()).default([]),
  contactEmail: z.string().email().optional(),
  certifications: z.array(z.string()).default([]),
  qualificationStatus: z
    .enum(["PENDING", "UNDER_REVIEW", "QUALIFIED", "CONDITIONAL", "REJECTED"])
    .default("UNDER_REVIEW"),
});

const updateVendorSchema = createVendorSchema.partial();

export const vendorsRouter = Router();

vendorsRouter.post(
  "/",
  authenticate,
  requireRoles("ORG_ADMIN", "PROJECT_MANAGER", "PROCUREMENT_MANAGER"),
  validateRequest({ body: createVendorSchema }),
  async (req, res) => {
    const now = new Date();
    const vendor: VendorDoc = {
      _id: new ObjectId(),
      organizationId: req.principal!.organizationId,
      name: req.body.name.trim(),
      aliases: req.body.aliases,
      contactEmail: req.body.contactEmail,
      certifications: req.body.certifications,
      qualificationStatus: req.body.qualificationStatus,
      createdAt: now,
      updatedAt: now,
    };

    await getDb().collection<VendorDoc>("vendors").insertOne(vendor);
    res.status(201).json(vendor);
  },
);

vendorsRouter.get("/", authenticate, async (req, res) => {
  const items = await getDb()
    .collection<VendorDoc>("vendors")
    .find({ organizationId: req.principal!.organizationId })
    .sort({ name: 1 })
    .toArray();
  res.json({ items });
});

vendorsRouter.get("/:vendorId", authenticate, async (req, res) => {
  const vendorId = req.params.vendorId as string;
  if (!ObjectId.isValid(vendorId)) {
    throw new BadRequestError("Invalid vendorId");
  }
  const vendor = await getDb()
    .collection<VendorDoc>("vendors")
    .findOne({ _id: new ObjectId(vendorId), organizationId: req.principal!.organizationId });
  if (!vendor) {
    throw new NotFoundError("Vendor not found");
  }
  res.json(vendor);
});

vendorsRouter.patch(
  "/:vendorId",
  authenticate,
  requireRoles("ORG_ADMIN", "PROJECT_MANAGER", "PROCUREMENT_MANAGER"),
  validateRequest({ body: updateVendorSchema }),
  async (req, res) => {
    const vendorId = req.params.vendorId as string;
    if (!ObjectId.isValid(vendorId)) {
      throw new BadRequestError("Invalid vendorId");
    }
    const updated = await getDb()
      .collection<VendorDoc>("vendors")
      .findOneAndUpdate(
        { _id: new ObjectId(vendorId), organizationId: req.principal!.organizationId },
        { $set: { ...req.body, updatedAt: new Date() } },
        { returnDocument: "after" },
      );
    if (!updated) {
      throw new NotFoundError("Vendor not found");
    }
    res.json(updated);
  },
);
