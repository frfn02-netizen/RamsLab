import { createHash } from "node:crypto";
import type { ObjectId } from "mongodb";

import type { CalendarIcsPerson } from "../meetings/calendar-ics.js";
import type { Meeting } from "../meetings/meeting.types.js";
import type {
  MeetingCalendarInvite,
  MeetingInviteCancelKind,
  MeetingInviteRecipient,
  MeetingInviteSnapshot,
  MeetingInviteState,
  MeetingInviteStatus,
} from "./meeting-invite.types.js";

type SnapshotMeeting = Pick<
  Meeting,
  | "title"
  | "description"
  | "mode"
  | "location"
  | "meetingLink"
  | "startAt"
  | "endAt"
>;

function trimmedOrNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function buildInviteSnapshot(
  meeting: SnapshotMeeting,
  organizer: CalendarIcsPerson | null,
  attendees: CalendarIcsPerson[],
): MeetingInviteSnapshot {
  return {
    title: meeting.title.trim(),
    description: meeting.description?.trim() ?? "",
    mode: meeting.mode ?? null,
    location: trimmedOrNull(meeting.location),
    meetingLink: trimmedOrNull(meeting.meetingLink),
    startAt: meeting.startAt,
    endAt: meeting.endAt,
    organizer,
    attendees,
  };
}

/**
 * Hash of what the calendar event shows. The attendee list is left out on
 * purpose: adding one participant should invite that person only, not resend
 * the invite to everyone already invited.
 */
export function inviteFingerprint(snapshot: MeetingInviteSnapshot): string {
  const visible = {
    title: snapshot.title,
    description: snapshot.description,
    mode: snapshot.mode,
    location: snapshot.location,
    meetingLink: snapshot.meetingLink,
    startAt: snapshot.startAt.toISOString(),
    endAt: snapshot.endAt.toISOString(),
    organizer: snapshot.organizer?.email.trim().toLowerCase() ?? null,
  };
  return createHash("sha256").update(JSON.stringify(visible)).digest("hex");
}

/**
 * Every new message to a recipient must carry a higher SEQUENCE than the last
 * one, or calendar clients ignore it as stale. The meeting's own counter is a
 * floor so a downloaded .ics never outranks a delivered invite.
 */
export function nextInviteSequence(
  existing: Pick<MeetingCalendarInvite, "desiredSequence"> | null,
  meetingSequence: number,
): number {
  const floor = Math.max(0, Math.trunc(meetingSequence));
  if (!existing) return floor;
  return Math.max(floor, existing.desiredSequence + 1);
}

/**
 * An invite may already be in the recipient's calendar when the provider
 * accepted it, a send is in flight, or a send ended without a clear answer.
 */
export function inviteMayBeInCalendar(
  existing: Pick<MeetingCalendarInvite, "sentState" | "status">,
): boolean {
  return (
    existing.sentState === "invited" ||
    existing.status === "sending" ||
    existing.status === "unknown"
  );
}

export interface PlanInviteRowInput {
  existing: MeetingCalendarInvite | null;
  meetingId: ObjectId;
  recipient: MeetingInviteRecipient;
  desiredState: MeetingInviteState;
  cancelKind?: MeetingInviteCancelKind;
  snapshot: MeetingInviteSnapshot;
  meetingSequence: number;
  now: Date;
}

export type InvitePlanAction =
  | { kind: "insert"; row: Omit<MeetingCalendarInvite, "_id"> }
  | {
      kind: "update";
      id: ObjectId;
      expectedVersion: number;
      set: Partial<MeetingCalendarInvite>;
    };

/** Decides how one recipient's row has to change. Returns null for no change. */
export function planInviteRow(input: PlanInviteRowInput): InvitePlanAction | null {
  const { existing, desiredState, snapshot, now } = input;
  const fingerprint = inviteFingerprint(snapshot);

  if (!existing) {
    if (desiredState === "cancelled") return null;
    return {
      kind: "insert",
      row: {
        meetingId: input.meetingId,
        recipientEmail: input.recipient.email,
        recipientName: input.recipient.name,
        desiredState: "invited",
        desiredSequence: nextInviteSequence(null, input.meetingSequence),
        cancelKind: null,
        fingerprint,
        snapshot,
        revision: 1,
        version: 1,
        sentState: null,
        sentSequence: null,
        sentFingerprint: null,
        status: "pending",
        attempts: 0,
        nextAttemptAt: null,
        leaseOwner: null,
        leaseExpiresAt: null,
        lastAttemptAt: null,
        sentAt: null,
        provider: null,
        providerMessageId: null,
        lastFailureReason: null,
        createdAt: now,
        updatedAt: now,
      },
    };
  }

  if (!existing._id) return null;
  if (existing.desiredState === desiredState) {
    if (desiredState === "cancelled") return null;
    if (existing.fingerprint === fingerprint) return null;
  }

  const sending = existing.status === "sending";
  let status: MeetingInviteStatus = sending ? "sending" : "pending";
  if (desiredState === "cancelled" && !inviteMayBeInCalendar(existing)) {
    // Nothing reached this calendar, so there is nothing to cancel.
    status = "skipped";
  }

  return {
    kind: "update",
    id: existing._id,
    expectedVersion: existing.version,
    set: {
      recipientName: input.recipient.name,
      desiredState,
      desiredSequence: nextInviteSequence(existing, input.meetingSequence),
      cancelKind:
        desiredState === "cancelled"
          ? (input.cancelKind ?? "meeting_cancelled")
          : null,
      fingerprint,
      snapshot,
      revision: existing.revision + 1,
      status,
      // A send in flight keeps its attempt count and lease until it finishes.
      ...(sending
        ? {}
        : {
            attempts: 0,
            nextAttemptAt: null,
            lastFailureReason: null,
          }),
      updatedAt: now,
    },
  };
}
