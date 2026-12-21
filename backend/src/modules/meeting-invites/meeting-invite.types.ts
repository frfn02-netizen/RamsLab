import type { ObjectId } from "mongodb";

import type { EmailFailureReason } from "../../lib/mailjet.js";
import type { CalendarIcsPerson } from "../meetings/calendar-ics.js";
import type { MeetingMode } from "../meetings/meeting.types.js";

export const MEETING_INVITE_COLLECTION = "meeting_calendar_invites";

/** Whether the recipient should currently have the event in their calendar. */
export type MeetingInviteState = "invited" | "cancelled";

/** Why a recipient's event is being removed, used for the email wording. */
export type MeetingInviteCancelKind = "meeting_cancelled" | "recipient_removed";

export const MEETING_INVITE_STATUSES = [
  "pending",
  "sending",
  "synced",
  "skipped",
  "failed",
  "unknown",
] as const;

export type MeetingInviteStatus = (typeof MEETING_INVITE_STATUSES)[number];

export type MeetingInviteFailureReason = EmailFailureReason;

/**
 * The meeting as it should appear in the recipient's calendar. It is stored
 * on the row so a CANCEL can still be built after the meeting is deleted.
 */
export interface MeetingInviteSnapshot {
  title: string;
  description: string;
  mode: MeetingMode | null;
  location: string | null;
  meetingLink: string | null;
  startAt: Date;
  endAt: Date;
  organizer: CalendarIcsPerson | null;
  attendees: CalendarIcsPerson[];
}

/**
 * One row per meeting and recipient email. `desired*` is what the recipient's
 * calendar should show; `sent*` is what the provider last accepted.
 * `revision` changes whenever the desired state changes; `version` changes on
 * every write and guards read-modify-write updates.
 */
export interface MeetingCalendarInvite {
  _id?: ObjectId;
  meetingId: ObjectId;
  recipientEmail: string;
  recipientName: string;
  desiredState: MeetingInviteState;
  desiredSequence: number;
  cancelKind: MeetingInviteCancelKind | null;
  fingerprint: string;
  snapshot: MeetingInviteSnapshot;
  revision: number;
  version: number;
  sentState: MeetingInviteState | null;
  sentSequence: number | null;
  sentFingerprint: string | null;
  status: MeetingInviteStatus;
  attempts: number;
  nextAttemptAt: Date | null;
  leaseOwner: string | null;
  leaseExpiresAt: Date | null;
  lastAttemptAt: Date | null;
  sentAt: Date | null;
  provider: string | null;
  providerMessageId: string | null;
  lastFailureReason: MeetingInviteFailureReason | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MeetingInviteRecipient {
  email: string;
  name: string;
}

export interface MeetingInviteCycleSummary {
  scanned: number;
  sent: number;
  skipped: number;
  retried: number;
  failed: number;
  unknown: number;
}
