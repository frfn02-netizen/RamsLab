import { ObjectId } from "mongodb";

export const USER_ROLES = {
  ALUMNI: "ALUMNI",
  DOSEN: "DOSEN",
  ADMIN: "ADMIN",
  /** Meetings workspace only, for staff who are neither lecturers nor admins. */
  RESEARCH_ASSOCIATE: "RESEARCH_ASSOCIATE",
} as const;

export type UserRole = (typeof USER_ROLES)[keyof typeof USER_ROLES];

export interface UserDirectoryEntry {
  _id?: ObjectId;
  displayName?: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  permissions?: string[];
  researchAssociate?: boolean;
  nip?: string;
  nidn?: string;
}

export interface User {
  _id?: ObjectId;

  displayName?: string;

  email: string;

  passwordHash: string;

  role: UserRole;

  isActive: boolean;

  permissions?: string[];

  /**
   * Research Associate add-on for ALUMNI accounts: the person keeps the alumni
   * portal and also gets the meetings workspace. Ignored for other roles.
   */
  researchAssociate?: boolean;

  mustChangePassword?: boolean;

  /** Incremented to revoke all previously issued access tokens. */
  tokenVersion?: number;

  lastLoginAt: Date | null;

  createdAt: Date;

  updatedAt: Date;
}

export interface UserReminderContact {
  _id?: ObjectId;
  displayName?: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  permissions?: string[];
  researchAssociate?: boolean;
}
