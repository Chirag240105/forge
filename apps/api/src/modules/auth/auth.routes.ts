import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../../common/middleware/auth.js";
import { validateRequest } from "../../common/middleware/validate.js";
import { loginUser, registerOrganizationAndAdmin } from "./auth.service.js";

const registerSchema = z.object({
  organizationName: z.string().min(2).max(120),
  organizationSlug: z
    .string()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/),
  email: z.string().email(),
  displayName: z.string().min(2).max(100),
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  organizationSlug: z.string().optional(),
});

export const authRouter = Router();

authRouter.post("/register", validateRequest({ body: registerSchema }), async (req, res) => {
  const result = await registerOrganizationAndAdmin({
    ...req.body,
    correlationId: req.correlationId,
  });
  res.status(201).json(result);
});

authRouter.post("/login", validateRequest({ body: loginSchema }), async (req, res) => {
  const result = await loginUser({
    ...req.body,
    correlationId: req.correlationId,
  });
  res.json(result);
});

authRouter.get("/me", authenticate, async (req, res) => {
  const p = req.principal!;
  res.json({
    userId: p.userId.toHexString(),
    email: p.email,
    displayName: p.displayName,
    organizationId: p.organizationId.toHexString(),
    role: p.role,
    projectIds: p.projectIds.map((id) => id.toHexString()),
  });
});
