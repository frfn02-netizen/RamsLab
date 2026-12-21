import { Router } from "express";
import { authenticate } from "../../middlewares/auth.middlewares.js";
import {
  PERMISSIONS,
  requirePermission,
} from "../../middlewares/permission.middlewares.js";
import { requireRole } from "../../middlewares/role.middlewares.js";
import { createRateLimiter } from "../../middlewares/rate-limit.middleware.js";
import { SECURITY_LIMITS } from "../../config/security.js";
import {
  createInternalAccountController,
  getUserDirectoryController,
  renameInternalAccountController,
  resetUserPasswordController,
} from "./user.controller.js";
import {
  deactivateUserController,
  deleteUserController,
  getDeletionImpactController,
  listUsersController,
  updateUserAccessController,
} from "./user-admin.controller.js";

const router = Router();

// Account management menu (ADMIN only). Every write revokes the target's
// sessions through tokenVersion.
router.get("/", authenticate, requireRole("ADMIN"), listUsersController);

router.post(
  "/internal",
  authenticate,
  requireRole("ADMIN"),
  createInternalAccountController,
);

router.get(
  "/directory",
  authenticate,
  requirePermission(PERMISSIONS.MEETINGS_DIRECTORY_READ),
  getUserDirectoryController,
);

router.patch(
  "/:id/name",
  authenticate,
  requireRole("ADMIN"),
  renameInternalAccountController,
);

router.post(
  "/:id/password-reset",
  authenticate,
  requireRole("ADMIN"),
  createRateLimiter({
    windowMs: SECURITY_LIMITS.passwordResetWindowMs,
    max: SECURITY_LIMITS.maxAdminPasswordResetsPerActor,
    message: "Too many password reset operations",
    keyGenerator: (req) => req.user?.userId ?? req.ip ?? "unknown",
  }),
  resetUserPasswordController,
);

router.get(
  "/:id/deletion-impact",
  authenticate,
  requireRole("ADMIN"),
  getDeletionImpactController,
);

router.patch(
  "/:id",
  authenticate,
  requireRole("ADMIN"),
  updateUserAccessController,
);

router.post(
  "/:id/deactivate",
  authenticate,
  requireRole("ADMIN"),
  deactivateUserController,
);

router.delete(
  "/:id",
  authenticate,
  requireRole("ADMIN"),
  deleteUserController,
);

export default router;
