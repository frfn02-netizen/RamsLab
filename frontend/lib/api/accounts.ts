import type { InternalAccountRole } from "@/types/auth";
import { apiRequest, apiRequestWithMeta } from "./client";
import type {
  AccountDeletionImpact,
  AccountDeletionResult,
  AdminAccount,
  AdminAccountList,
  AdminAccountListQuery,
} from "@/types/accounts";

const userPath = (id: string) => `/users/${encodeURIComponent(id)}`;

/** Admin-only account list with server-side search and paging. */
export async function getAdminAccounts(
  query: AdminAccountListQuery = {},
  signal?: AbortSignal,
): Promise<AdminAccountList> {
  const params = new URLSearchParams();
  if (query.search?.trim()) params.set("search", query.search.trim());
  if (query.role) params.set("role", query.role);
  if (query.status) params.set("status", query.status);
  params.set("page", String(query.page ?? 1));
  params.set("limit", String(query.limit ?? 20));

  const envelope = await apiRequestWithMeta<AdminAccount[]>(
    `/users?${params.toString()}`,
    { signal },
  );
  return {
    items: envelope.data ?? [],
    total: envelope.total ?? 0,
    page: envelope.page ?? 1,
    totalPages: envelope.totalPages ?? 1,
  };
}

export const updateAdminAccount = (
  id: string,
  input: {
    role?: InternalAccountRole;
    isActive?: boolean;
    researchAssociate?: boolean;
  },
) =>
  apiRequest<AdminAccount>(userPath(id), {
    method: "PATCH",
    body: JSON.stringify(input),
  });

export const getAccountDeletionImpact = (id: string) =>
  apiRequest<AccountDeletionImpact>(`${userPath(id)}/deletion-impact`);

export const deleteAdminAccount = (id: string) =>
  apiRequest<AccountDeletionResult>(userPath(id), { method: "DELETE" });
