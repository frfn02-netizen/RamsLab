import type { UserRole } from "@/types/auth";

export const MEETING_MODES = ["OFFLINE", "ONLINE"] as const;
export type MeetingMode = (typeof MEETING_MODES)[number];

export const MEETING_STATUSES = [
  "UPCOMING",
  "ONGOING",
  "PAST",
  "CANCELLED",
] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

export const RECURRENCE_FREQUENCIES = ["WEEKLY", "MONTHLY"] as const;
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];
export type RecurrenceFrequencyInput = "NONE" | RecurrenceFrequency;

export interface MeetingRecurrenceRule {
  frequency: RecurrenceFrequency;
  /** Normalized ISO calendar date, `YYYY-MM-DD`. */
  until: string;
}

export interface MeetingRecurrenceInput {
  frequency: RecurrenceFrequencyInput;
  until?: string | null;
}

export interface MeetingUserSummary {
  id: string;
  displayName?: string;
  fullName?: string;
  email: string;
  role: UserRole;
}

export interface MeetingCalendarPic {
  id: string;
  fullName: string;
  email: string;
}

export interface Meeting {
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
  primaryPicIds?: string[];
  picIds?: string[];
  pics?: MeetingUserSummary[];
  primaryPic?: MeetingUserSummary;
  primaryPics?: MeetingUserSummary[];
  participants: MeetingUserSummary[];
  participantIds: string[];
  manualInternalParticipants?: string[];
  meetingLink: string | null;
  additionalReminderEmails?: string[];
  calendarSequence?: number;
  recurrenceGroupId?: string | null;
  recurrenceRule?: MeetingRecurrenceRule | null;
  status?: MeetingStatus;
  cancelledAt?: string | null;
  cancelledBy?: string | null;
  cancellationReason?: string | null;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
  canCancel?: boolean;
  canDelete?: boolean;
  isOrganizer?: boolean;
  involvesHighlightedUser?: boolean;
}

export interface MeetingCalendarCreator {
  id: string;
  displayName?: string;
  role: UserRole;
}

export interface MeetingCalendarEvent {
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
  primaryPicName?: string;
  primaryPicNames?: string[];
  primaryPics?: MeetingCalendarPic[];
  participantCount?: number;
  involvesHighlightedUser?: boolean;
  recurrenceGroupId?: string | null;
  recurrenceRule?: MeetingRecurrenceRule | null;
}

export interface MeetingAgendaPagination {
  limit: number;
  offset: number;
  hasMore: boolean;
  nextOffset: number | null;
}

export interface MeetingAgendaPage {
  items: MeetingCalendarEvent[];
  pagination: MeetingAgendaPagination;
}

export interface MeetingConflict {
  busy: boolean;
  _id?: string;
  title?: string;
  startAt?: string;
  endAt?: string;
  participants?: MeetingUserSummary[];
}

export interface MeetingInput {
  title: string;
  description: string;
  clientName: string | null;
  mode: MeetingMode;
  location: string | null;
  startAt: string;
  endAt: string;
  /** Legacy single-PIC input kept for older payload consumers. */
  primaryPicId?: string;
  primaryPicIds: string[];
  picIds: string[];
  participantIds: string[];
  manualInternalParticipants?: string[];
  meetingLink: string | null;
  additionalReminderEmails?: string[];
  recurrence?: MeetingRecurrenceInput;
}

export type MeetingUpdateInput = Partial<MeetingInput> & {
  expectedUpdatedAt?: string;
};

export interface MeetingSaveResult {
  meeting: Meeting;
  conflicts: MeetingConflict[];
  recurrence?: {
    groupId: string | null;
    occurrenceCount: number;
  };
}

export interface UserDirectoryEntry {
  id: string;
  displayName?: string;
  email: string;
  role: UserRole;
  /** Alumni account with the Research Associate add-on. */
  researchAssociate?: boolean;
  nip?: string;
  nidn?: string;
}
