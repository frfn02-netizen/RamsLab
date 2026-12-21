import { z } from "zod";
import { USER_ROLES } from "./user.types.js";

export const createInternalAccountSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(200),
  email: z.string().trim().email("Invalid email address").toLowerCase(),
  role: z.enum([
    USER_ROLES.ADMIN,
    USER_ROLES.DOSEN,
    USER_ROLES.RESEARCH_ASSOCIATE,
  ]),
});

export const renameInternalAccountSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(200),
});

export const adminUserListQuerySchema = z.object({
  search: z.string().trim().max(200).optional().default(""),
  role: z
    .enum([
      USER_ROLES.ADMIN,
      USER_ROLES.DOSEN,
      USER_ROLES.RESEARCH_ASSOCIATE,
      USER_ROLES.ALUMNI,
    ])
    .optional(),
  status: z.enum(["active", "inactive"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
});

/**
 * Only internal roles can be assigned here; alumni accounts keep their role and
 * take the Research Associate add-on instead.
 */
export const adminUserUpdateSchema = z
  .object({
    role: z
      .enum([
        USER_ROLES.ADMIN,
        USER_ROLES.DOSEN,
        USER_ROLES.RESEARCH_ASSOCIATE,
      ])
      .optional(),
    isActive: z.boolean().optional(),
    researchAssociate: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.role !== undefined ||
      value.isActive !== undefined ||
      value.researchAssociate !== undefined,
    { message: "Provide role, isActive or researchAssociate" },
  );

export type AdminUserListQuery = z.infer<typeof adminUserListQuerySchema>;
export type AdminUserUpdateInput = z.infer<typeof adminUserUpdateSchema>;
