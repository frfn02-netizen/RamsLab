import type { UserRole } from "../users/user.types.js";

export interface JwtPayload {
  userId: string;
  role: UserRole;
  tokenVersion: number;
  permissions?: string[];
  /** Alumni account with the Research Associate add-on. */
  researchAssociate?: boolean;
}
