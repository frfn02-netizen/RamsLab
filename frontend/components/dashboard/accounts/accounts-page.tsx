"use client";

import { useEffect, useId, useState } from "react";
import { useToast } from "@/components/providers/toast-providers";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  Pagination,
  inputClass,
} from "@/components/ui";
import { TableSkeleton } from "@/components/skeletons";
import CustomSelect from "@/components/ui/custom-select";
import { getUserFacingError } from "@/lib/api/errors";
import {
  deleteAdminAccount,
  getAdminAccounts,
  updateAdminAccount,
} from "@/lib/api/accounts";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import type { AdminAccount, AdminAccountList } from "@/types/accounts";
import type { UserRole } from "@/types/auth";
import AccountDialog from "./account-dialog";
import DeleteAccountDialog from "./delete-account-dialog";

const PAGE_SIZE = 20;

const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Admin",
  DOSEN: "Dosen",
  ALUMNI: "Alumni",
};

const PROFILE_LABELS = { DOSEN: "Lecturer profile", ALUMNI: "Alumni profile" };

const lastSignInFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

type PendingAction =
  | { kind: "role"; account: AdminAccount; role: "ADMIN" | "DOSEN" }
  | { kind: "status"; account: AdminAccount; isActive: boolean }
  | { kind: "delete"; account: AdminAccount };

function lastSignIn(value: string | null) {
  return value ? lastSignInFormat.format(new Date(value)) : "Never";
}

export default function AccountsPage() {
  const { success, error: notifyError } = useToast();
  const searchId = useId();
  const roleFilterId = useId();
  const statusFilterId = useId();

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 300);
  const [role, setRole] = useState<"" | UserRole>("");
  const [status, setStatus] = useState<"" | "active" | "inactive">("");
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);

  const [list, setList] = useState<AdminAccountList | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Loading is derived: the page is loading until the request for the current
  // filters has answered, success or failure.
  const requestKey = JSON.stringify([
    debouncedSearch,
    role,
    status,
    page,
    reloadKey,
  ]);
  const [answeredKey, setAnsweredKey] = useState<string | null>(null);
  const loading = answeredKey !== requestKey;

  const [pending, setPending] = useState<PendingAction | null>(null);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getAdminAccounts(
      {
        search: debouncedSearch,
        role: role || undefined,
        status: status || undefined,
        page,
        limit: PAGE_SIZE,
      },
      controller.signal,
    )
      .then((result) => {
        setList(result);
        setError(null);
        setAnsweredKey(requestKey);
        if (result.page > result.totalPages) setPage(result.totalPages);
      })
      .catch((reason) => {
        if (controller.signal.aborted) return;
        setError(getUserFacingError(reason));
        setAnsweredKey(requestKey);
      });
    return () => controller.abort();
  }, [debouncedSearch, role, status, page, reloadKey, requestKey]);

  function replaceAccount(next: AdminAccount) {
    setList((current) =>
      current
        ? {
            ...current,
            items: current.items.map((item) =>
              item.id === next.id ? next : item,
            ),
          }
        : current,
    );
  }

  async function confirmPending() {
    if (!pending) return;
    setWorking(true);
    try {
      if (pending.kind === "delete") {
        const result = await deleteAdminAccount(pending.account.id);
        success(`${result.email} was deleted.`);
        setPending(null);
        setReloadKey((key) => key + 1);
        return;
      }
      const updated = await updateAdminAccount(
        pending.account.id,
        pending.kind === "role"
          ? { role: pending.role }
          : { isActive: pending.isActive },
      );
      replaceAccount(updated);
      success(
        pending.kind === "role"
          ? `${updated.displayName} is now ${updated.role === "ADMIN" ? "an admin" : "a dosen"}.`
          : updated.isActive
            ? `${updated.displayName} can sign in again.`
            : `${updated.displayName} can no longer sign in.`,
      );
      setPending(null);
    } catch (reason) {
      notifyError(getUserFacingError(reason));
    } finally {
      setWorking(false);
    }
  }

  const filtersActive = Boolean(search.trim() || role || status);
  const items = list?.items ?? [];

  return (
    <div className="p-5 sm:p-7 lg:p-9">
      {pending?.kind === "delete" && (
        <DeleteAccountDialog
          account={pending.account}
          deleting={working}
          onCancel={() => setPending(null)}
          onConfirm={() => void confirmPending()}
          onDisableInstead={() =>
            setPending({
              kind: "status",
              account: pending.account,
              isActive: false,
            })
          }
        />
      )}
      {pending && pending.kind !== "delete" && (
        <ConfirmAccessDialog
          action={pending}
          working={working}
          onCancel={() => setPending(null)}
          onConfirm={() => void confirmPending()}
        />
      )}

      <div className="mx-auto max-w-7xl space-y-7">
        <PageHeader
          title="Accounts"
          description="Every login on the platform. Changing a role or disabling sign-in ends that person's current session right away."
        />

        <Card className="grid gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_11rem_11rem] sm:items-end">
          <div className="min-w-0">
            <label
              htmlFor={searchId}
              className="mb-2 block text-sm font-semibold"
            >
              Search accounts
            </label>
            <input
              id={searchId}
              type="search"
              className={inputClass}
              placeholder="Name or email"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </div>
          <div>
            <label
              id={`${roleFilterId}-label`}
              htmlFor={roleFilterId}
              className="mb-2 block text-sm font-semibold"
            >
              Role
            </label>
            <CustomSelect
              id={roleFilterId}
              ariaLabelledby={`${roleFilterId}-label`}
              value={role}
              onChange={(next) => {
                setRole(next as "" | UserRole);
                setPage(1);
              }}
              options={[
                { value: "", label: "All roles" },
                { value: "ADMIN", label: "Admin" },
                { value: "DOSEN", label: "Dosen" },
                { value: "ALUMNI", label: "Alumni" },
              ]}
            />
          </div>
          <div>
            <label
              id={`${statusFilterId}-label`}
              htmlFor={statusFilterId}
              className="mb-2 block text-sm font-semibold"
            >
              Status
            </label>
            <CustomSelect
              id={statusFilterId}
              ariaLabelledby={`${statusFilterId}-label`}
              value={status}
              onChange={(next) => {
                setStatus(next as "" | "active" | "inactive");
                setPage(1);
              }}
              options={[
                { value: "", label: "All statuses" },
                { value: "active", label: "Can sign in" },
                { value: "inactive", label: "Disabled" },
              ]}
            />
          </div>
        </Card>

        {error && !loading ? (
          <ErrorState
            message={error}
            onRetry={() => setReloadKey((key) => key + 1)}
          />
        ) : loading && !list ? (
          <TableSkeleton rows={6} columns={5} minWidth="min-w-0" />
        ) : items.length === 0 ? (
          <EmptyState
            title={filtersActive ? "No matching accounts" : "No accounts yet"}
            description={
              filtersActive
                ? "Try another name, email, role, or status."
                : "Accounts appear here once someone is given a login."
            }
          />
        ) : (
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/8 px-5 py-3 text-sm text-[var(--rams-gray)]">
              <p>
                {list?.total} account{list?.total === 1 ? "" : "s"}
              </p>
              {loading && <p role="status">Updating…</p>}
            </div>
            <div
              className="hidden grid-cols-[minmax(0,2fr)_9rem_8rem_7.5rem_minmax(14rem,1.4fr)] gap-4 border-b border-black/8 bg-[var(--rams-gray-light)] px-5 py-3 text-xs font-semibold text-[var(--rams-charcoal)] xl:grid"
              aria-hidden="true"
            >
              <span>Account</span>
              <span>Role</span>
              <span>Status</span>
              <span>Last sign-in</span>
              <span className="text-right">Actions</span>
            </div>
            <ul className="divide-y divide-black/8">
              {items.map((account) => (
                <AccountRow
                  key={account.id}
                  account={account}
                  disabled={working}
                  onRoleChange={(nextRole) =>
                    setPending({ kind: "role", account, role: nextRole })
                  }
                  onToggleActive={() =>
                    setPending({
                      kind: "status",
                      account,
                      isActive: !account.isActive,
                    })
                  }
                  onDelete={() => setPending({ kind: "delete", account })}
                />
              ))}
            </ul>
            <Pagination
              page={list?.page ?? 1}
              totalPages={list?.totalPages ?? 1}
              disabled={loading}
              onPageChange={setPage}
            />
          </Card>
        )}
      </div>
    </div>
  );
}

function AccountRow({
  account,
  disabled,
  onRoleChange,
  onToggleActive,
  onDelete,
}: {
  account: AdminAccount;
  disabled: boolean;
  onRoleChange: (role: "ADMIN" | "DOSEN") => void;
  onToggleActive: () => void;
  onDelete: () => void;
}) {
  const roleEditable = !account.isSelf && account.role !== "ALUMNI";

  return (
    <li className="grid gap-3 px-5 py-4 xl:grid-cols-[minmax(0,2fr)_9rem_8rem_7.5rem_minmax(14rem,1.4fr)] xl:items-center xl:gap-4">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 font-semibold text-[var(--rams-charcoal)]">
          <span className="break-words">{account.displayName}</span>
          {account.isSelf && <Badge>You</Badge>}
        </p>
        <p className="break-all text-sm text-[var(--rams-gray)]">
          {account.email}
        </p>
        {account.linkedProfile && (
          <p className="mt-1 text-xs text-[var(--rams-gray)]">
            {PROFILE_LABELS[account.linkedProfile]}
          </p>
        )}
      </div>

      <div className="flex items-center gap-2 xl:block">
        <span className="w-24 shrink-0 text-xs font-semibold text-[var(--rams-gray)] xl:hidden">
          Role
        </span>
        {roleEditable ? (
          <CustomSelect
            ariaLabel={`Role for ${account.displayName}`}
            className="w-full max-w-[9rem]"
            triggerClassName="min-h-11"
            disabled={disabled}
            value={account.role}
            onChange={(next) => {
              if (next !== account.role) onRoleChange(next as "ADMIN" | "DOSEN");
            }}
            options={[
              { value: "ADMIN", label: "Admin" },
              { value: "DOSEN", label: "Dosen" },
            ]}
          />
        ) : (
          <Badge tone={account.role === "ADMIN" ? "red" : "neutral"}>
            {ROLE_LABELS[account.role]}
          </Badge>
        )}
      </div>

      <div className="flex items-center gap-2 xl:block">
        <span className="w-24 shrink-0 text-xs font-semibold text-[var(--rams-gray)] xl:hidden">
          Status
        </span>
        <Badge tone={account.isActive ? "green" : "amber"}>
          {account.isActive ? "Can sign in" : "Disabled"}
        </Badge>
      </div>

      <div className="flex items-center gap-2 text-sm text-[var(--rams-charcoal)] xl:block">
        <span className="w-24 shrink-0 text-xs font-semibold text-[var(--rams-gray)] xl:hidden">
          Last sign-in
        </span>
        {lastSignIn(account.lastLoginAt)}
      </div>

      {account.isSelf ? (
        <p className="text-sm text-[var(--rams-gray)] xl:text-right">
          Ask another admin to change your account.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2 xl:justify-end">
          <Button variant="secondary" disabled={disabled} onClick={onToggleActive}>
            {account.isActive ? "Disable sign-in" : "Enable sign-in"}
          </Button>
          <Button
            variant="secondary"
            disabled={disabled}
            onClick={onDelete}
            className="text-red-800 hover:bg-red-50"
          >
            Delete
          </Button>
        </div>
      )}
    </li>
  );
}

function ConfirmAccessDialog({
  action,
  working,
  onCancel,
  onConfirm,
}: {
  action: Exclude<PendingAction, { kind: "delete" }>;
  working: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { account } = action;
  const name = account.displayName;

  let title: string;
  let body: string;
  let confirmLabel: string;
  if (action.kind === "role") {
    const label = ROLE_LABELS[action.role].toLowerCase();
    title = `Make ${name} ${label === "admin" ? "an admin" : "a dosen"}?`;
    body =
      action.role === "ADMIN"
        ? `Admins manage every part of this dashboard, including other accounts. ${name} is signed out now and signs in again with the new role.`
        : `${name} loses access to this dashboard and keeps the meetings workspace. They are signed out now and sign in again with the new role.`;
    confirmLabel = action.role === "ADMIN" ? "Make admin" : "Make dosen";
  } else if (action.isActive) {
    title = `Enable sign-in for ${name}?`;
    body = `${account.email} can sign in again with their current password.`;
    confirmLabel = "Enable sign-in";
  } else {
    title = `Disable sign-in for ${name}?`;
    body = `${account.email} is signed out now and cannot sign in until an admin enables the account again. Profiles and meetings stay as they are.`;
    confirmLabel = "Disable sign-in";
  }

  return (
    <AccountDialog
      title={title}
      busy={working}
      onClose={onCancel}
      footer={
        <>
          <Button variant="secondary" disabled={working} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant={action.kind === "status" && !action.isActive ? "danger" : "primary"}
            disabled={working}
            onClick={onConfirm}
          >
            {working ? "Saving…" : confirmLabel}
          </Button>
        </>
      }
    >
      <p className="break-words">{body}</p>
    </AccountDialog>
  );
}
