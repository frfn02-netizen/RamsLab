"use client";

import { useEffect, useId, useState } from "react";
import { Button, inputClass } from "@/components/ui";
import { getUserFacingError } from "@/lib/api/errors";
import { getAccountDeletionImpact } from "@/lib/api/accounts";
import type { AccountDeletionImpact, AdminAccount } from "@/types/accounts";
import AccountDialog from "./account-dialog";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/**
 * Delete confirmation. It first asks the API what the account is linked to,
 * shows why a delete is blocked when it is, and otherwise asks the admin to
 * type the email address before the delete button unlocks.
 */
export default function DeleteAccountDialog({
  account,
  deleting,
  onCancel,
  onConfirm,
  onDisableInstead,
}: {
  account: AdminAccount;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  onDisableInstead: () => void;
}) {
  const confirmId = useId();
  const [impact, setImpact] = useState<AccountDeletionImpact | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");

  useEffect(() => {
    let cancelled = false;
    getAccountDeletionImpact(account.id)
      .then((result) => {
        if (!cancelled) setImpact(result);
      })
      .catch((reason) => {
        if (!cancelled) setLoadError(getUserFacingError(reason));
      });
    return () => {
      cancelled = true;
    };
  }, [account.id]);

  const matches =
    typed.trim().toLowerCase() === account.email.trim().toLowerCase();
  const blocked = impact !== null && !impact.canDelete;
  const canOfferDisable = blocked && account.isActive && !account.isSelf;

  return (
    <AccountDialog
      title={`Delete ${account.displayName}?`}
      busy={deleting}
      onClose={onCancel}
      footer={
        <>
          <Button variant="secondary" disabled={deleting} onClick={onCancel}>
            {blocked || loadError ? "Close" : "Cancel"}
          </Button>
          {canOfferDisable && (
            <Button variant="secondary" onClick={onDisableInstead}>
              Disable sign-in instead
            </Button>
          )}
          {impact?.canDelete && (
            <Button
              variant="danger"
              disabled={!matches || deleting}
              onClick={onConfirm}
            >
              {deleting ? "Deleting…" : "Delete account"}
            </Button>
          )}
        </>
      }
    >
      {!impact && !loadError && (
        <p role="status">Checking what this account is linked to…</p>
      )}

      {loadError && (
        <p role="alert" className="font-semibold text-red-800">
          {loadError}
        </p>
      )}

      {blocked && (
        <>
          <p>This account cannot be deleted yet:</p>
          <ul className="list-disc space-y-1 pl-5 text-[var(--rams-charcoal)]">
            {impact.blockers.map((blocker) => (
              <li key={blocker.code}>{blocker.message}.</li>
            ))}
          </ul>
          {impact.meetings.blocking.length > 0 && (
            <div>
              <p className="font-semibold text-[var(--rams-charcoal)]">
                Meetings to reassign
              </p>
              <ul className="mt-1 space-y-1">
                {impact.meetings.blocking.map((meeting) => (
                  <li key={meeting.id} className="break-words">
                    {meeting.title}{" "}
                    <span className="whitespace-nowrap">
                      ({dateFormat.format(new Date(meeting.startAt))})
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {impact?.canDelete && (
        <>
          <p>
            This permanently removes{" "}
            <span className="break-all font-semibold text-[var(--rams-charcoal)]">
              {account.email}
            </span>
            . It cannot be undone.
          </p>
          <p>
            {impact.meetings.total === 0
              ? "The account is not on any meeting."
              : `The account is taken off ${plural(impact.meetings.total, "meeting")} (${impact.meetings.upcoming} upcoming).`}
            {impact.meetings.created === 1 &&
              " The meeting it created stays in the calendar without a creator name."}
            {impact.meetings.created > 1 &&
              ` The ${impact.meetings.created} meetings it created stay in the calendar without a creator name.`}
          </p>
          <div>
            <label
              htmlFor={confirmId}
              className="mb-2 block font-semibold text-[var(--rams-charcoal)]"
            >
              Type the email address to confirm
            </label>
            <input
              id={confirmId}
              type="email"
              autoComplete="off"
              spellCheck={false}
              className={inputClass}
              value={typed}
              disabled={deleting}
              onChange={(event) => setTyped(event.target.value)}
              placeholder={account.email}
            />
          </div>
        </>
      )}
    </AccountDialog>
  );
}
