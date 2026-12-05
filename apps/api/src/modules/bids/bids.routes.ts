import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { assertProjectAccess, authenticate, requireRoles } from "../../common/middleware/auth.js";
import { validateRequest } from "../../common/middleware/validate.js";
import { BadRequestError, NotFoundError } from "../../common/errors/app-error.js";
import { multiplyMoney, sumMoney } from "../../common/utils/money.js";
import { getDb } from "../../database/connection.js";
import type {
  BidDoc,
  BidLineItemDoc,
  ProcurementPackageDoc,
  VendorDoc,
} from "../../database/models/documents.js";

const lineItemInputSchema = z.object({
  description: z.string().min(1),
  quantity: z.union([z.number().positive(), z.string().regex(/^\d+(\.\d+)?$/)]),
  unit: z.string().min(1).default("lot"),
  unitPrice: z.union([z.number().nonnegative(), z.string().regex(/^\d+(\.\d+)?$/)]),
  inclusions: z.array(z.string()).default([]),
  exclusions: z.array(z.string()).default([]),
});

const createBidSchema = z.object({
  vendorId: z.string().min(1),
  documentVersionIds: z.array(z.string()).default([]),
  currency: z.string().length(3).default("USD"),
  quotedTotal: z.union([z.number().nonnegative(), z.string().regex(/^\d+(\.\d+)?$/)]).optional(),
  paymentTerms: z.string().optional(),
  validityDays: z.number().int().positive().optional(),
  leadTimeWeeks: z.number().int().positive().optional(),
  inclusions: z.array(z.string()).default([]),
  exclusions: z.array(z.string()).default([]),
  assumptions: z.array(z.string()).default([]),
  lineItems: z.array(lineItemInputSchema).default([]),
});

/**
 * Bid submission routes: persists supplier bids and line items while computing
 * line totals and quotedTotal deterministically via Decimal.js.
 */
export const bidsRouter = Router();

bidsRouter.post(
  "/packages/:packageId/bids",
  authenticate,
  requireRoles("ORG_ADMIN", "PROJECT_MANAGER", "PROCUREMENT_MANAGER"),
  validateRequest({ body: createBidSchema }),
  async (req, res) => {
    const packageId = req.params.packageId as string;
    if (!ObjectId.isValid(packageId) || !ObjectId.isValid(req.body.vendorId)) {
      throw new BadRequestError("Invalid packageId or vendorId");
    }

    const db = getDb();
    const principal = req.principal!;

    const pkg = await db
      .collection<ProcurementPackageDoc>("procurementPackages")
      .findOne({ _id: new ObjectId(packageId), organizationId: principal.organizationId });
    if (!pkg) {
      throw new NotFoundError("Procurement package not found");
    }
    assertProjectAccess(principal, pkg.projectId);

    const vendor = await db
      .collection<VendorDoc>("vendors")
      .findOne({ _id: new ObjectId(req.body.vendorId), organizationId: principal.organizationId });
    if (!vendor) {
      throw new NotFoundError("Vendor not found in organization");
    }

    const now = new Date();
    const bidId = new ObjectId();
    const currency = (req.body.currency as string).toUpperCase();

    const lineItems: BidLineItemDoc[] = (req.body.lineItems as Array<z.infer<typeof lineItemInputSchema>>).map(
      (item) => {
        const totalPrice = multiplyMoney(item.quantity, item.unitPrice);
        return {
          _id: new ObjectId(),
          organizationId: principal.organizationId,
          projectId: pkg.projectId,
          packageId: pkg._id,
          bidId,
          description: item.description,
          quantity: String(item.quantity),
          unit: item.unit,
          unitPrice: String(item.unitPrice),
          totalPrice,
          currency,
          inclusions: item.inclusions,
          exclusions: item.exclusions,
          sourceRefs: [],
          normalizationStatus: "NORMALIZED",
          createdAt: now,
        };
      },
    );

    const computedTotal =
      lineItems.length > 0
        ? sumMoney(lineItems.map((li) => li.totalPrice))
        : sumMoney([req.body.quotedTotal ?? "0"]);

    const docVersionObjectIds = (req.body.documentVersionIds as string[]).map((id) => {
      if (!ObjectId.isValid(id)) throw new BadRequestError(`Invalid documentVersionId: ${id}`);
      return new ObjectId(id);
    });

    const bid: BidDoc = {
      _id: bidId,
      organizationId: principal.organizationId,
      projectId: pkg.projectId,
      packageId: pkg._id,
      vendorId: vendor._id,
      documentVersionIds: docVersionObjectIds,
      currency,
      quotedTotal: computedTotal,
      normalizedTotal: computedTotal,
      paymentTerms: req.body.paymentTerms,
      validityDays: req.body.validityDays,
      leadTimeWeeks: req.body.leadTimeWeeks,
      inclusions: req.body.inclusions,
      exclusions: req.body.exclusions,
      assumptions: req.body.assumptions,
      submittedAt: now,
      status: "RECEIVED",
      normalizationStatus: lineItems.length > 0 ? "NORMALIZED" : "PENDING",
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    await db.collection<BidDoc>("bids").insertOne(bid);
    if (lineItems.length > 0) {
      await db.collection<BidLineItemDoc>("bidLineItems").insertMany(lineItems);
    }

    res.status(201).json({ bid, lineItems });
  },
);

bidsRouter.get("/packages/:packageId/bids", authenticate, async (req, res) => {
  const packageId = req.params.packageId as string;
  if (!ObjectId.isValid(packageId)) {
    throw new BadRequestError("Invalid packageId");
  }
  const db = getDb();
  const pkg = await db
    .collection<ProcurementPackageDoc>("procurementPackages")
    .findOne({ _id: new ObjectId(packageId), organizationId: req.principal!.organizationId });
  if (!pkg) {
    throw new NotFoundError("Procurement package not found");
  }
  assertProjectAccess(req.principal!, pkg.projectId);

  const bids = await db
    .collection<BidDoc>("bids")
    .find({ organizationId: req.principal!.organizationId, packageId: pkg._id })
    .sort({ createdAt: -1 })
    .toArray();
  res.json({ items: bids });
});

bidsRouter.get("/bids/:bidId", authenticate, async (req, res) => {
  const bidId = req.params.bidId as string;
  if (!ObjectId.isValid(bidId)) {
    throw new BadRequestError("Invalid bidId");
  }
  const db = getDb();
  const bid = await db
    .collection<BidDoc>("bids")
    .findOne({ _id: new ObjectId(bidId), organizationId: req.principal!.organizationId });
  if (!bid) {
    throw new NotFoundError("Bid not found");
  }
  assertProjectAccess(req.principal!, bid.projectId);

  const lineItems = await db
    .collection<BidLineItemDoc>("bidLineItems")
    .find({ organizationId: req.principal!.organizationId, bidId: bid._id })
    .toArray();

  res.json({ bid, lineItems });
});
