import type { Request, Response } from "express";
import { ZodError } from "zod";

import { HttpError } from "../../middlewares/error.middleware.js";
import {
  adminUserListQuerySchema,
  adminUserUpdateSchema,
} from "./user.schema.js";
import {
  deleteUserAccount,
  getAccountDeletionImpact,
  listUsersForAdmin,
  updateUserAccess,
} from "./user-admin.service.js";

function sendError(res: Response, error: unknown, fallback: string) {
  if (error instanceof ZodError) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: error.issues.map(({ path, message }) => ({ path, message })),
    });
  }
  if (error instanceof HttpError) {
    const blockers =
      error.details &&
      typeof error.details === "object" &&
      "blockers" in error.details
        ? (error.details as { blockers: unknown }).blockers
        : undefined;
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
      ...(error.code ? { code: error.code } : {}),
      ...(blockers ? { errors: blockers } : {}),
    });
  }
  console.error(fallback, error instanceof Error ? error.message : error);
  return res.status(500).json({ success: false, message: fallback });
}

function actorId(req: Request) {
  // `authenticate` always runs first on these routes.
  return req.user!.userId;
}

export async function listUsersController(req: Request, res: Response) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const query = adminUserListQuerySchema.parse(req.query);
    const result = await listUsersForAdmin(query, actorId(req));
    return res.json({
      success: true,
      data: result.items,
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages: result.totalPages,
    });
  } catch (error) {
    return sendError(res, error, "Failed to fetch users");
  }
}

export async function getDeletionImpactController(req: Request, res: Response) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const impact = await getAccountDeletionImpact(
      req.params.id as string,
      actorId(req),
    );
    return res.json({ success: true, data: impact });
  } catch (error) {
    return sendError(res, error, "Failed to check account deletion");
  }
}

export async function updateUserAccessController(req: Request, res: Response) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const input = adminUserUpdateSchema.parse(req.body);
    const user = await updateUserAccess(
      req.params.id as string,
      actorId(req),
      input,
      req.ip,
    );
    return res.json({ success: true, data: user });
  } catch (error) {
    return sendError(res, error, "Failed to update user");
  }
}

export async function deactivateUserController(req: Request, res: Response) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const user = await updateUserAccess(
      req.params.id as string,
      actorId(req),
      { isActive: false },
      req.ip,
    );
    return res.json({ success: true, data: user });
  } catch (error) {
    return sendError(res, error, "Failed to deactivate user");
  }
}

export async function deleteUserController(req: Request, res: Response) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const result = await deleteUserAccount(
      req.params.id as string,
      actorId(req),
      req.ip,
    );
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, "Failed to delete user");
  }
}
