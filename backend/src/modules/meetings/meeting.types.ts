import { ObjectId } from "mongodb";
import type { UserRole } from "../users/user.types.js";
import type { MeetingRecurrenceRule } from "./meeting.recurrence.js";

export const MEETING_MODES = ["OFFLINE", "ONLINE"] as const;
export type MeetingMode = (typeof MEETING_MODES)[number];

export const MEETING_STATUSES = [
  "UPCOMING",
  "ONGOING",
  "PAST",
  "CANCELLED",
] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

export interface ExternalParticipant {
  id?: string;
  fullName: string;
  email?: string;
  organization?: string;
}

export interface MeetingGuestInvitation {
  externalParticipantId: string;
  tokenHash: string;
  createdAt: Date;
  expiresAt: Date;
  revokedAt?: Date;
}

export interface Meeting {
  _id?: ObjectId;
  title: string;
  description: string;
  clientName?: string | null;
  mode?: MeetingMode | null;
  location?: string | null;
  guestDescription?: string;
  startAt: Date;
  endAt: Date;
  createdBy: ObjectId;
  /** Legacy single PIC field. Still readable on pre-migration documents. */
  primaryPicId?: ObjectId;
  /** Canonical multi-select PIC field. */
  primaryPicIds?: ObjectId[];
  picIds?: ObjectId[];
  organizerId?: ObjectId;
  delegatedUserIds?: ObjectId[];
  participantIds: ObjectId[];
  externalParticipants?: ExternalParticipant[];
  /** Free-form internal attendees that do not (yet) have a registered account. */
  manualInternalParticipants?: string[];
  meetingLink: string | null;
  /** Extra reminder recipients without internal accounts. Email channel only. */
  additionalReminderEmails?: string[];
  /** Monotonic revision for RFC 5545 SEQUENCE; absent on legacy documents. */
  calendarSequence?: number;
  /** Shared across every materialized instance of a recurring series. */
  recurrenceGroupId?: string | null;
  recurrenceRule?: MeetingRecurrenceRule | null;
  cancelledAt?: Date;
  cancelledBy?: ObjectId;
  cancellationReason?: string;
  guestInvitations?: MeetingGuestInvitation[];
  createdAt: Date;
  updatedAt: Date;
}

export interface MeetingUserSummary {
  id: string;
  displayName?: string;
  /** Explicit alias used by reminder emails and other non-UI consumers. */
  fullName?: string;
  email: string;
  role: UserRole;
}

export interface MeetingCalendarPic {
  id: string;
  fullName: string;
  email: string;
}

export interface MeetingResponse {
  _id: string;
  title: string;
  description: string;
  clientName: string | null;
  mode: MeetingMode | null;
  location: string | null;
  startAt: string;
  endAt: string;
  createdBy: MeetingUserSummary | null;
  primaryPicId?: string;
  primaryPicIds: string[];
  picIds?: string[];
  pics?: MeetingUserSummary[];
  primaryPic?: MeetingUserSummary;
  primaryPics: MeetingUserSummary[];
  participants: MeetingUserSummary[];
  participantIds: string[];
  manualInternalParticipants: string[];
  meetingLink: string | null;
  additionalReminderEmails: string[];
  calendarSequence: number;
  recurrenceGroupId: string | null;
  recurrenceRule: MeetingRecurrenceRule | null;
  status: MeetingStatus;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
  canCancel: boolean;
  canDelete: boolean;
  isOrganizer: boolean;
  involvesHighlightedUser: boolean;
}

export interface MeetingCalendarCreator {
  id: string;
  displayName?: string;
  role: UserRole;
}

export interface MeetingCalendarResponse {
  _id: string;
  title: string;
  startAt: string;
  endAt: string;
  createdBy: MeetingCalendarCreator | null;
  canViewDetails: boolean;
  status?: MeetingStatus;
  clientName?: string | null;
  mode?: MeetingMode | null;
  location?: string | null;
  meetingLink?: string | null;
  /** Legacy alias for the first primary PIC's display name. */
  primaryPicName?: string;
  /** Every primary PIC display name, in selection order. */
  primaryPicNames?: string[];
  /** Hydrated primary PICs for agenda/detail consumers. */
  primaryPics?: MeetingCalendarPic[];
  participantCount?: number;
  involvesHighlightedUser?: boolean;
  recurrenceGroupId?: string | null;
  recurrenceRule?: MeetingRecurrenceRule | null;
}

export interface MeetingConflict {
  busy: boolean;
  _id?: string;
  title?: string;
  startAt?: string;
  endAt?: string;
  participants?: MeetingUserSummary[];
}
