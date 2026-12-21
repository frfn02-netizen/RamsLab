import type { UserRole } from "./user.types.js";

/**
 * Pure guard rules for the admin account menu. Kept free of database access so
 * every branch can be unit tested; the service feeds in the current counts.
 */

export type AccountGuardCode =
  | "SELF_ACTION"
  | "LAST_ADMIN"
  | "ALUMNI_ROLE_LOCKED"
  | "ALUMNI_ONLY_ADDON"
  | "LINKED_PROFILE"
  | "SOLE_MEETING_PIC";

export interface AccountGuardViolation {
  code: AccountGuardCode;
  message: string;
}

export interface AccountTarget {
  id: string;
  role: UserRole;
  isActive: boolean;
}

export interface AccountChange {
  role?: "ADMIN" | "DOSEN" | "RESEARCH_ASSOCIATE";
  isActive?: boolean;
  researchAssociate?: boolean;
}

/** `otherActiveAdmins` counts active admins excluding the target account. */
export function checkAccountUpdate(
  actorId: string,
  target: AccountTarget,
  change: AccountChange,
  otherActiveAdmins: number,
): AccountGuardViolation | null {
  const roleChanges = change.role !== undefined && change.role !== target.role;
  const deactivates = change.isActive === false && target.isActive;

  if (actorId === target.id && (roleChanges || deactivates)) {
    return {
      code: "SELF_ACTION",
      message: "You cannot change the role or status of your own account",
    };
  }
  if (roleChanges && target.role === "ALUMNI") {
    return {
      code: "ALUMNI_ROLE_LOCKED",
      message:
        "Alumni accounts keep the ALUMNI role. Turn on Research Associate instead",
    };
  }
  if (change.researchAssociate !== undefined && target.role !== "ALUMNI") {
    return {
      code: "ALUMNI_ONLY_ADDON",
      message:
        "The Research Associate add-on is for alumni accounts. Use the Research Associate role instead",
    };
  }

  const removesAdmin =
    target.role === "ADMIN" && target.isActive && (roleChanges || deactivates);
  if (removesAdmin && otherActiveAdmins < 1) {
    return {
      code: "LAST_ADMIN",
      message: "At least one active admin account must remain",
    };
  }

  return null;
}

export function checkAccountDeletion(input: {
  actorId: string;
  target: AccountTarget;
  otherActiveAdmins: number;
  linkedProfile: "DOSEN" | "ALUMNI" | null;
  soleMeetingPicCount: number;
}): AccountGuardViolation[] {
  const violations: AccountGuardViolation[] = [];

  if (input.actorId === input.target.id) {
    violations.push({
      code: "SELF_ACTION",
      message: "You cannot delete your own account",
    });
  }
  if (input.target.role === "ADMIN" && input.otherActiveAdmins < 1) {
    violations.push({
      code: "LAST_ADMIN",
      message: "The last active admin account cannot be deleted",
    });
  }
  if (input.linkedProfile === "DOSEN") {
    violations.push({
      code: "LINKED_PROFILE",
      message:
        "This account owns a lecturer profile. Delete the profile from the Lecturers menu first",
    });
  } else if (input.linkedProfile === "ALUMNI") {
    violations.push({
      code: "LINKED_PROFILE",
      message:
        "This account owns an alumni profile. Delete the profile from the Alumni menu first",
    });
  }
  if (input.soleMeetingPicCount > 0) {
    violations.push({
      code: "SOLE_MEETING_PIC",
      message: `This account is the only PIC of ${input.soleMeetingPicCount} upcoming meeting(s). Reassign the PIC first`,
    });
  }

  return violations;
}
