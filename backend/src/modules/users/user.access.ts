import type { Filter } from "mongodb";

import {
  MEETING_MEMBER_PERMISSIONS,
  PERMISSIONS,
} from "../../middlewares/permission.middlewares.js";
import type { User, UserRole } from "./user.types.js";

/**
 * One place that answers "who may use the meetings workspace". Before this,
 * `role === "ADMIN" || role === "DOSEN"` was repeated across modules, so a new
 * role had to be added in every copy.
 */
export const MEETING_ROLES: readonly UserRole[] = [
  "ADMIN",
  "DOSEN",
  "RESEARCH_ASSOCIATE",
];

/** Roles an admin can assign from the Accounts menu or the internal form. */
export const INTERNAL_ROLES = MEETING_ROLES;
export type InternalRole = "ADMIN" | "DOSEN" | "RESEARCH_ASSOCIATE";

interface AccessSubject {
  role: UserRole | string;
  researchAssociate?: boolean;
  permissions?: readonly string[];
}

export function isAlumniResearchAssociate(user: AccessSubject): boolean {
  return user.role === "ALUMNI" && user.researchAssociate === true;
}

export function hasMeetingAccess(user: AccessSubject): boolean {
  return (
    MEETING_ROLES.includes(user.role as UserRole) ||
    isAlumniResearchAssociate(user) ||
    (user.permissions ?? []).includes(PERMISSIONS.MEETINGS_ACCESS)
  );
}

/** Stored grants plus the meeting permissions the add-on implies. */
export function effectivePermissions(
  user: Pick<User, "role" | "permissions" | "researchAssociate">,
): string[] {
  const granted = Array.isArray(user.permissions) ? user.permissions : [];
  if (!isAlumniResearchAssociate(user)) return [...granted];
  return [...new Set([...granted, ...MEETING_MEMBER_PERMISSIONS])];
}

/** Mongo filter matching every account that `hasMeetingAccess` accepts. */
export function meetingAccessFilter(): Filter<User> {
  return {
    $or: [
      { role: { $in: [...MEETING_ROLES] } },
      { role: "ALUMNI", researchAssociate: true },
      { permissions: PERMISSIONS.MEETINGS_ACCESS },
    ],
  };
}
