import type { Request, Response } from "express";
import { MongoServerError, ObjectId } from "mongodb";
import { ZodError } from "zod";
import { adminResetPassword } from "../auth/auth.service.js";
import { HttpError } from "../../middlewares/error.middleware.js";
import { createInternalAccount } from "./user.service.js";
import {
  createInternalAccountSchema,
  renameInternalAccountSchema,
} from "./user.schema.js";
import {
  findActiveUsersDirectory,
  renameInternalAccount,
} from "./user.repository.js";
import { runInternalParticipantSync } from "../../scripts/internal-participant-sync.js";

export async function createInternalAccountController(
  req: Request,
  res: Response,
) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const input = createInternalAccountSchema.parse(req.body);
    const account = await createInternalAccount(input);
    return res.status(201).json({ success: true, data: account });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: error.issues.map(({ path, message }) => ({ path, message })),
      });
    }
    if (error instanceof HttpError) {
      return res
        .status(error.statusCode)
        .json({ success: false, message: error.message });
    }
    if (error instanceof MongoServerError && error.code === 11000) {
      return res
        .status(409)
        .json({ success: false, message: "Email is already registered" });
    }
    return res.status(500).json({
      success: false,
      message: "Failed to create internal account",
    });
  }
}

export async function getUserDirectoryController(_req: Request, res: Response) {
  try {
    const users = await findActiveUsersDirectory();
    return res.json({
      success: true,
      data: users.map((user) => ({
        id: user._id?.toString() ?? "",
        displayName:
          user.displayName?.trim() || user.email.split("@", 1)[0] || user.email,
        email: user.email,
        role: user.role,
        ...(user.nip ? { nip: user.nip } : {}),
        ...(user.nidn ? { nidn: user.nidn } : {}),
      })),
    });
  } catch {
    return res
      .status(500)
      .json({ success: false, message: "Failed to fetch user directory" });
  }
}

export async function syncInternalParticipantsController(
  _req: Request,
  res: Response,
) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const result = await runInternalParticipantSync();
    return res.json({
      success: true,
      data: {
        updated: result.updated,
        created: result.created,
        unchanged: result.unchanged,
        total: result.rows.length,
        rows: result.rows.map((row) => ({
          fullName: row.fullName,
          email: row.email,
          action: row.action,
          profileUpdated: row.profileUpdated,
          changes: row.changes,
        })),
      },
    });
  } catch {
    return res
      .status(500)
      .json({ success: false, message: "Failed to sync internal participants" });
  }
}

export async function renameInternalAccountController(
  req: Request,
  res: Response,
) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const input = renameInternalAccountSchema.parse(req.body);
    if (!ObjectId.isValid(req.params.id as string)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid user id" });
    }

    const result = await renameInternalAccount(
      new ObjectId(req.params.id as string),
      input.fullName,
    );
    if (!result.user) {
      return res
        .status(404)
        .json({ success: false, message: "Internal account not found" });
    }

    return res.json({
      success: true,
      data: {
        id: result.user._id?.toString() ?? "",
        displayName: result.user.displayName ?? input.fullName,
        email: result.user.email,
        role: result.user.role,
        profileUpdated: result.profileUpdated,
      },
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: error.issues.map(({ path, message }) => ({ path, message })),
      });
    }
    return res
      .status(500)
      .json({ success: false, message: "Failed to rename internal account" });
  }
}

export async function resetUserPasswordController(req: Request, res: Response) {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (!req.user) {
      return res
        .status(401)
        .json({ success: false, message: "Authentication required" });
    }

    const result = await adminResetPassword(
      req.params.id as string,
      req.user.userId,
      req.ip,
    );

    return res.json({ success: true, data: result });
  } catch (error) {
    if (error instanceof HttpError) {
      return res
        .status(error.statusCode)
        .json({ success: false, message: error.message });
    }
    return res
      .status(500)
      .json({ success: false, message: "Failed to reset password" });
  }
}
