"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Badge, Button, Card } from "@/components/ui";
import { useToast } from "@/components/providers/toast-providers";
import { getUserFacingError } from "@/lib/api/errors";
import { getUserDirectory } from "@/lib/api/meetings";
import {
  renameInternalAccount,
  syncInternalParticipants,
} from "@/lib/api/modules";
import type { UserDirectoryEntry } from "@/types/meetings";

function accountName(entry: UserDirectoryEntry) {
  return entry.displayName?.trim() || entry.email;
}

/**
 * Admin-only roster of every internal login account, including staff who have
 * no public lecturer profile. Names here are the canonical display names used
 * across meetings and reminder emails.
 */
export default function InternalAccountsCard({
  onRenamed,
}: {
  onRenamed?: (email: string, fullName: string) => void;
}) {
  const { success, error: notifyError } = useToast();
  const [entries, setEntries] = useState<UserDirectoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmingSync, setConfirmingSync] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setEntries(await getUserDirectory());
    } catch (reason) {
      setError(getUserFacingError(reason));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function startEditing(entry: UserDirectoryEntry) {
    setEditingId(entry.id);
    setDraft(accountName(entry));
  }

  function cancelEditing() {
    setEditingId(null);
    setDraft("");
  }

  async function save(event: FormEvent<HTMLFormElement>, entry: UserDirectoryEntry) {
    event.preventDefault();
    const fullName = draft.trim();
    if (fullName.length < 2) {
      notifyError("Enter at least 2 characters for the account name.");
      return;
    }

    setSavingId(entry.id);
    try {
      const result = await renameInternalAccount(entry.id, fullName);
      setEntries((current) =>
        current.map((item) =>
          item.id === entry.id
            ? { ...item, displayName: result.displayName }
            : item,
        ),
      );
      onRenamed?.(entry.email, result.displayName);
      success(`${result.displayName} was renamed successfully.`);
      cancelEditing();
    } catch (reason) {
      notifyError(getUserFacingError(reason));
    } finally {
      setSavingId(null);
    }
  }

  async function runSync() {
    setSyncing(true);
    try {
      const result = await syncInternalParticipants();
      for (const row of result.rows) {
        onRenamed?.(row.email, row.fullName);
      }
      setSyncMessage(
        `Synced ${result.total} participants: ${result.updated} updated, ${result.created} created, ${result.unchanged} unchanged.`,
      );
      success("Participant names synced successfully.");
      setConfirmingSync(false);
      await load();
    } catch (reason) {
      notifyError(getUserFacingError(reason));
    } finally {
      setSyncing(false);
    }
  }

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-[var(--rams-charcoal)]">
            Internal accounts
          </h2>
          <p className="mt-1 text-sm text-[var(--rams-gray)]">
            Every staff login, including accounts without a public lecturer
            profile. Renaming here updates meeting and reminder displays.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral">{entries.length} accounts</Badge>
          <Button
            type="button"
            variant="secondary"
            disabled={syncing}
            onClick={() => {
              setConfirmingSync(true);
              setSyncMessage(null);
            }}
            className="min-h-9 px-3 py-1.5 text-xs"
          >
            Sync participant names
          </Button>
        </div>
      </div>

      {confirmingSync && (
        <div
          role="alertdialog"
          aria-label="Confirm participant name sync"
          className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3"
        >
          <p className="text-sm leading-6 text-amber-900">
            This renames matched staff accounts to the 12 official participant
            names and activates Putu Widhi. It is safe to run more than once.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={syncing}
              onClick={() => void runSync()}
              className="min-h-9 px-3 py-1.5 text-xs"
            >
              {syncing ? "Syncing…" : "Confirm sync"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={syncing}
              onClick={() => setConfirmingSync(false)}
              className="min-h-9 px-3 py-1.5 text-xs"
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      {syncMessage && (
        <p
          role="status"
          className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800"
        >
          {syncMessage}
        </p>
      )}

      {error && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          <span className="min-w-0 flex-1">{error}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="font-bold underline underline-offset-2"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <p className="mt-5 text-sm text-[var(--rams-gray)]">
          Loading internal accounts…
        </p>
      ) : entries.length === 0 ? (
        <p className="mt-5 text-sm text-[var(--rams-gray)]">
          No internal accounts are available yet.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-black/8">
          {entries.map((entry) => {
            const name = accountName(entry);
            const editing = editingId === entry.id;
            const saving = savingId === entry.id;

            return (
              <li
                key={entry.id}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center"
              >
                {editing ? (
                  <form
                    onSubmit={(event) => void save(event, entry)}
                    className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
                  >
                    <label
                      htmlFor={`account-name-${entry.id}`}
                      className="sr-only"
                    >
                      Account name for {entry.email}
                    </label>
                    <input
                      id={`account-name-${entry.id}`}
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      autoFocus
                      maxLength={200}
                      className="min-h-10 min-w-0 flex-1 rounded-md border border-black/15 bg-white px-3 py-2 text-sm text-[var(--rams-charcoal)] outline-none focus:border-[var(--rams-red)] focus:ring-2 focus:ring-red-100"
                    />
                    <Button
                      type="submit"
                      disabled={saving}
                      className="min-h-10 px-3 py-1.5"
                    >
                      {saving ? "Saving…" : "Save"}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={saving}
                      onClick={cancelEditing}
                      className="min-h-10 px-3 py-1.5"
                    >
                      Cancel
                    </Button>
                  </form>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[var(--rams-charcoal)]">
                        {name}
                      </p>
                      <p className="truncate text-xs text-[var(--rams-gray)]">
                        {entry.email}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge tone={entry.role === "ADMIN" ? "red" : "neutral"}>
                        {entry.role}
                      </Badge>
                      <Button
                        type="button"
                        variant="secondary"
                        aria-label={`Rename ${name}`}
                        onClick={() => startEditing(entry)}
                        className="min-h-9 px-3 py-1.5 text-xs"
                      >
                        Rename
                      </Button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
