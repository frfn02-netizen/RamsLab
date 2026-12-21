import type { UserRole } from "./auth";

export type AccountLinkedProfile = "DOSEN" | "ALUMNI" | null;

export interface AdminAccount {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  /** Alumni account with the Research Associate add-on (meetings access). */
  researchAssociate: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string | null;
  linkedProfile: AccountLinkedProfile;
  isSelf: boolean;
}

export interface AdminAccountListQuery {
  search?: string;
  role?: UserRole;
  status?: "active" | "inactive";
  page?: number;
  limit?: number;
}

export interface AdminAccountList {
  items: AdminAccount[];
  total: number;
  page: number;
  totalPages: number;
}

export interface AccountGuardViolation {
  code:
    | "SELF_ACTION"
    | "LAST_ADMIN"
    | "ALUMNI_ROLE_LOCKED"
    | "ALUMNI_ONLY_ADDON"
    | "LINKED_PROFILE"
    | "SOLE_MEETING_PIC";
  message: string;
}

export interface AccountDeletionImpact {
  user: AdminAccount;
  canDelete: boolean;
  blockers: AccountGuardViolation[];
  meetings: {
    total: number;
    upcoming: number;
    created: number;
    blocking: { id: string; title: string; startAt: string }[];
  };
}

export interface AccountDeletionResult {
  id: string;
  email: string;
  meetingsUpdated: number;
}
