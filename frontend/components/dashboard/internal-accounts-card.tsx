"use client";

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { Badge, Button, Card } from "@/components/ui";
import { useToast } from "@/components/providers/toast-providers";
import { getUserFacingError } from "@/lib/api/errors";
import { getUserDirectory } from "@/lib/api/meetings";
import { renameInternalAccount } from "@/lib/api/modules";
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
  const panelId = useId();
  const searchId = useId();
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [entries, setEntries] = useState<UserDirectoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);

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

  const normalizedQuery = query.trim().toLowerCase();
  const filteredEntries = normalizedQuery
    ? entries.filter((entry) =>
        [accountName(entry), entry.email].some((value) =>
          value.toLowerCase().includes(normalizedQuery),
        ),
      )
    : entries;

  return (
    <Card>
      <h2>
        <button
          type="button"
          onClick={() => setExpanded((current) => !current)}
          aria-expanded={expanded}
          aria-controls={panelId}
          className="flex min-h-11 w-full cursor-pointer items-start justify-between gap-3 p-5 text-left transition-colors hover:bg-slate-50/80 focus:outline-none focus-visible:ring-1 focus-visible:ring-slate-300"
        >
          <span className="min-w-0">
            <span className="block font-display text-lg font-semibold text-[var(--rams-charcoal)]">
              Internal accounts
            </span>
            <span className="mt-1 block text-sm leading-6 text-[var(--rams-gray)]">
              Every staff login, including accounts without a public lecturer
              profile.
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-3 pt-0.5">
            <Badge tone="neutral">{entries.length} accounts</Badge>
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={`h-4 w-4 shrink-0 text-[var(--rams-gray)] transition-transform duration-200 ${
                expanded ? "rotate-180" : ""
              }`}
            >
              <path d="m4 6 4 4 4-4" />
            </svg>
          </span>
        </button>
      </h2>

      <div id={panelId} hidden={!expanded}>
        {expanded && (
          <>
            <div className="border-y border-slate-100 bg-slate-50/50 px-5 py-3">
              <input
                id={searchId}
                type="search"
                aria-label="Search internal accounts"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filter by name or email..."
                className="h-9 w-full max-w-md rounded-md border border-slate-200 bg-white px-3 text-sm text-[var(--rams-charcoal)] outline-none transition placeholder:text-slate-400 focus:border-slate-300 focus:ring-1 focus:ring-slate-200"
              />
            </div>

            {error && (
              <div className="mx-5 my-3 flex flex-wrap items-center gap-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                <span className="min-w-0 flex-1">{error}</span>
                <button
                  type="button"
                  onClick={() => void load()}
                  className="cursor-pointer font-bold underline underline-offset-2"
                >
                  Retry
                </button>
              </div>
            )}

            {loading ? (
              <p className="px-5 py-4 text-sm text-[var(--rams-gray)]">
                Loading internal accounts…
              </p>
            ) : entries.length === 0 ? (
              <p className="px-5 py-4 text-sm text-[var(--rams-gray)]">
                No internal accounts are available yet.
              </p>
            ) : filteredEntries.length === 0 ? (
              <p className="px-5 py-4 text-sm text-[var(--rams-gray)]">
                No accounts match your search.
              </p>
            ) : (
              <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
                {filteredEntries.map((entry) => {
                  const name = accountName(entry);
                  const editing = editingId === entry.id;
                  const saving = savingId === entry.id;

                  return (
                    <li
                      key={entry.id}
                      className="flex flex-col gap-2 px-5 py-2.5 sm:flex-row sm:items-center"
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
                            <p className="truncate text-sm font-medium text-[var(--rams-charcoal)]">
                              {name}
                            </p>
                            <p className="truncate text-xs text-slate-500">
                              {entry.email}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <Badge
                              tone={entry.role === "ADMIN" ? "red" : "neutral"}
                            >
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
          </>
        )}
      </div>
    </Card>
  );
}
