import bcrypt from "bcrypt";

import { HttpError } from "../../middlewares/error.middleware.js";
import { generateTemporaryPassword } from "../auth/auth.utils.js";
import { getUsersCollection } from "./user.repository.js";
import { USER_ROLES } from "./user.types.js";
import type { InternalRole } from "./user.access.js";

export interface CreateAlumniUserInput {
  email: string;
  password: string;
}

export async function createAlumniUser(input: CreateAlumniUserInput) {
  const users = getUsersCollection();

  const email = input.email.trim().toLowerCase();

  const existingUser = await users.findOne({
    email,
  });

  if (existingUser) {
    throw new Error("Email is already registered");
  }

  const passwordHash = await bcrypt.hash(input.password, 12);

  const now = new Date();

  const result = await users.insertOne({
    email,
    passwordHash,
    role: USER_ROLES.ALUMNI,
    isActive: true,
    mustChangePassword: false,
    tokenVersion: 0,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
  });

  return {
    id: result.insertedId.toString(),
    email,
    role: USER_ROLES.ALUMNI,
  };
}
export interface CreateDosenUserInput {
  email: string;
  password?: string;
}

export interface CreateInternalAccountInput {
  fullName: string;
  email: string;
  role: InternalRole;
}

/**
 * Provision a standalone internal account without a public lecturer profile.
 * The generated password is returned once and must be changed on first login.
 */
export async function createInternalAccount(input: CreateInternalAccountInput) {
  const users = getUsersCollection();
  const email = input.email.trim().toLowerCase();
  const displayName = input.fullName.trim();

  if (await users.findOne({ email })) {
    throw new HttpError(409, "Email is already registered");
  }

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await bcrypt.hash(temporaryPassword, 12);
  const now = new Date();

  const result = await users.insertOne({
    displayName,
    email,
    passwordHash,
    role: input.role,
    isActive: true,
    mustChangePassword: true,
    tokenVersion: 0,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
  });

  return {
    id: result.insertedId.toString(),
    displayName,
    email,
    role: input.role,
    isActive: true,
    mustChangePassword: true,
    temporaryPassword,
  };
}

export async function createDosenUser(input: CreateDosenUserInput) {
  const users = getUsersCollection();

  const email = input.email.trim().toLowerCase();

  const existingUser = await users.findOne({
    email,
  });

  if (existingUser) {
    throw new Error("Email is already registered");
  }

  const generatedPassword = input.password
    ? undefined
    : generateTemporaryPassword();
  const password = input.password ?? generatedPassword!;
  const passwordHash = await bcrypt.hash(password, 12);

  const now = new Date();

  const result = await users.insertOne({
    email,
    passwordHash,
    role: USER_ROLES.DOSEN,
    isActive: true,
    mustChangePassword: true,
    tokenVersion: 0,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
  });

  return {
    id: result.insertedId.toString(),
    email,
    role: USER_ROLES.DOSEN,
    isActive: true,
    ...(generatedPassword ? { temporaryPassword: generatedPassword } : {}),
  };
}
