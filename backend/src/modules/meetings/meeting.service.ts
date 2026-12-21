import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { HttpError } from "../../middlewares/error.middleware.js";
import { SECURITY_LIMITS } from "../../config/security.js";
import { isSafeMeetingUrl } from "../../lib/url-security.js";
import { meetingInvolvesHighlightedUser } from "../../config/meeting-highlight.js";
import {
  findActiveInternalEmailContacts,
  findUsersByIds,
} from "../users/user.repository.js";
import type { JwtPayload } from "../auth/auth.types.js";
import type { UserDirectoryEntry } from "../users/user.types.js";
import {
  cancelMeeting as cancelMeetingRecord,
  createMeeting as createMeetingRecord,
  createMeetingSeries as createMeetingSeriesRecord,
  deleteMeeting as deleteMeetingRecord,
  deleteMeetingsByRecurrenceGroup,
  findMeetingById,
  findMeetingsForAgenda,
  findMeetingsForCalendar,
  findMeetingsForUser,
  findOverlappingMeetings,
  toObjectId,
  updateMeeting as updateMeetingRecord,
} from "./meeting.repository.js";
import {
  mergedPrimaryPicIds,
  type CancelMeetingInput,
  type ConflictCheckInput,
  type CreateMeetingInput,
  type UpdateMeetingInput,
} from "./meeting.schema.js";
import {
  MAX_RECURRENCE_INSTANCES,
  RECURRENCE_LIMIT_MESSAGE,
  RECURRENCE_UNTIL_MESSAGE,
  generateRecurringMeetingDates,
  type MeetingOccurrence,
  type MeetingRecurrenceRule,
} from "./meeting.recurrence.js";

export {
  MAX_RECURRENCE_INSTANCES,
  RECURRENCE_LIMIT_MESSAGE,
  RECURRENCE_UNTIL_MESSAGE,
  generateRecurringMeetingDates,
};
import type {
  Meeting,
  MeetingCalendarCreator,
  MeetingCalendarResponse,
  MeetingConflict,
  MeetingMode,
  MeetingResponse,
  MeetingStatus,
  MeetingUserSummary,
} from "./meeting.types.js";
import {
  generateMeetingCalendarIcs,
  type CalendarIcsPerson,
} from "./calendar-ics.js";
import { scheduleMeetingCalendarInvites } from "../meeting-invites/meeting-invite.service.js";

const MEETING_ALREADY_ENDED_MESSAGE =
  "Meeting has already ended and cannot be cancelled.";
const MEETING_ALREADY_ENDED_CODE = "MEETING_ALREADY_ENDED";

function assertDate(value: Date, label: string) {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new HttpError(400, `${label} is invalid`);
  }
}

export function assertMeetingWindow(startAt: Date, endAt: Date) {
  assertDate(startAt, "Start time");
  assertDate(endAt, "End time");
  if (endAt.getTime() <= startAt.getTime()) {
    throw new HttpError(400, "End time must be after start time");
  }
}

async function withoutInternalRecipientEmails(
  emails: string[] | undefined,
): Promise<string[] | undefined> {
  if (!emails || emails.length === 0) return emails;

  // Internal staff should be added as participants, not duplicated through the
  // free-form reminder list. Match against every active ADMIN/DOSEN address.
  const internalEmails = new Set(
    (await findActiveInternalEmailContacts()).map((contact) =>
      contact.email.trim().toLowerCase(),
    ),
  );
  return emails.filter(
    (email) => !internalEmails.has(email.trim().toLowerCase()),
  );
}

type MeetingDetailFields = {
  clientName?: string | null;
  mode?: MeetingMode | null;
  location?: string | null;
  meetingLink?: string | null;
  manualInternalParticipants?: string[];
  additionalReminderEmails?: string[];
};

function normalizeMeetingDetails<T extends MeetingDetailFields>(meeting: T): T {
  const normalized = { ...meeting } as T & MeetingDetailFields;
  if (typeof normalized.clientName === "string") {
    normalized.clientName = normalized.clientName.trim() || null;
  }
  if (typeof normalized.location === "string") {
    normalized.location = normalized.location.trim() || null;
  }
  if (typeof normalized.meetingLink === "string") {
    normalized.meetingLink = normalized.meetingLink.trim() || null;
  }
  if (Array.isArray(normalized.manualInternalParticipants)) {
    normalized.manualInternalParticipants = [
      ...new Set(
        normalized.manualInternalParticipants
          .map((email) => email.trim().toLowerCase())
          .filter(Boolean),
      ),
    ];
  }
  if (Array.isArray(normalized.additionalReminderEmails)) {
    normalized.additionalReminderEmails = [
      ...new Set(
        normalized.additionalReminderEmails
          .map((email) => email.trim().toLowerCase())
          .filter(Boolean),
      ),
    ];
  }

  if (normalized.mode === "OFFLINE") {
    const location = normalized.location?.trim();
    if (!location) {
      throw new HttpError(
        400,
        "A physical location is required for offline meetings",
      );
    }
    const meetingLink = normalized.meetingLink?.trim() || null;
    if (meetingLink && !isSafeMeetingUrl(meetingLink)) {
      throw new HttpError(
        400,
        "A valid meeting URL is required when a link is provided",
      );
    }
    normalized.location = location;
    normalized.meetingLink = meetingLink;
  } else if (normalized.mode === "ONLINE") {
    const meetingLink = normalized.meetingLink?.trim();
    if (!meetingLink || !isSafeMeetingUrl(meetingLink)) {
      throw new HttpError(
        400,
        "A valid meeting URL is required for online meetings",
      );
    }
    normalized.location = null;
    normalized.meetingLink = meetingLink;
  }

  return normalized;
}

function uniqueObjectIds(values: ObjectId[]): ObjectId[] {
  const seen = new Set<string>();
  const result: ObjectId[] = [];
  for (const value of values) {
    const key = value.toString();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}

/**
 * Links manual participant emails to registered internal accounts when one
 * exists. Unmatched emails are kept as free-form manual participants so the
 * reminder pipeline can still reach them. This prevents the same person from
 * existing twice (once as a user id and once as an email string).
 */
async function resolveManualInternalParticipants(options: {
  emails: string[] | undefined;
  participantIds: ObjectId[];
  creatorId: ObjectId;
}): Promise<{ participantIds: ObjectId[]; manualInternalParticipants: string[] }> {
  const normalizedEmails = [
    ...new Set(
      (options.emails ?? [])
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  if (normalizedEmails.length === 0) {
    return {
      participantIds: options.participantIds,
      manualInternalParticipants: [],
    };
  }

  const contacts = await findActiveInternalEmailContacts();
  const userIdByEmail = new Map(
    contacts
      .filter((contact) => Boolean(contact._id))
      .map((contact) => [
        contact.email.trim().toLowerCase(),
        contact._id!.toString(),
      ]),
  );

  const seenIds = new Set(options.participantIds.map((id) => id.toString()));
  const creatorKey = options.creatorId.toString();
  const linkedIds: ObjectId[] = [];
  const manualInternalParticipants: string[] = [];

  for (const email of normalizedEmails) {
    const userId = userIdByEmail.get(email);
    if (userId) {
      // The creator is already the implicit organizer, so never duplicate them.
      if (userId !== creatorKey && !seenIds.has(userId)) {
        const objectId = toObjectId(userId);
        if (objectId) {
          seenIds.add(userId);
          linkedIds.push(objectId);
        }
      }
      continue;
    }
    manualInternalParticipants.push(email);
  }

  return {
    participantIds: uniqueObjectIds([
      ...options.participantIds,
      ...linkedIds,
    ]),
    manualInternalParticipants,
  };
}

function normalizeParticipantIds(
  ids: string[],
  creatorId: ObjectId,
): ObjectId[] {
  const creatorKey = creatorId.toString();
  const parsed = ids
    .map(toObjectId)
    .filter((value): value is ObjectId => value !== null)
    .filter((value) => value.toString() !== creatorKey);
  return uniqueObjectIds(parsed);
}

async function assertValidParticipants(ids: ObjectId[]) {
  if (ids.length === 0) return;

  const entries = await findUsersByIds(ids);
  const valid = new Set(
    entries
      .filter(
        (entry) =>
          entry.isActive && (entry.role === "ADMIN" || entry.role === "DOSEN"),
      )
      .map((entry) => entry._id?.toString()),
  );
  if (ids.some((id) => !valid.has(id.toString()))) {
    throw new HttpError(
      400,
      "Participants must be active accounts with meeting access",
    );
  }
}

function summary(entry: UserDirectoryEntry): MeetingUserSummary {
  const fallbackName = entry.email.split("@", 1)[0] || entry.email;
  const displayName = entry.displayName?.trim() || fallbackName;
  return {
    id: entry._id?.toString() ?? "",
    displayName,
    fullName: displayName,
    email: entry.email,
    role: entry.role,
  };
}

function isInternalRole(actor: JwtPayload) {
  return actor.role === "ADMIN" || actor.role === "DOSEN";
}

function canManageOwnMeeting(actor: JwtPayload) {
  return actor.role === "ADMIN" || actor.role === "DOSEN";
}

function assertSharedAgendaAccess(actor: JwtPayload) {
  if (!isInternalRole(actor)) {
    throw new HttpError(403, "The shared agenda is available to RAMS accounts");
  }
}

export function getMeetingStatus(
  meeting: Pick<Meeting, "startAt" | "endAt" | "cancelledAt">,
  now = new Date(),
): MeetingStatus {
  if (meeting.cancelledAt) return "CANCELLED";

  const current = now.getTime();
  if (current < meeting.startAt.getTime()) return "UPCOMING";
  if (current < meeting.endAt.getTime()) return "ONGOING";
  return "PAST";
}

export function assertMeetingNotEnded(
  meeting: Pick<Meeting, "endAt">,
  now = new Date(),
) {
  if (meeting.endAt.getTime() <= now.getTime()) {
    throw new HttpError(
      409,
      MEETING_ALREADY_ENDED_MESSAGE,
      undefined,
      MEETING_ALREADY_ENDED_CODE,
    );
  }
}

/**
 * Reads the canonical multi-PIC selection and transparently upgrades legacy
 * documents that only carry the single `primaryPicId` field.
 */
export function meetingPrimaryPicIds(
  meeting: Pick<Meeting, "primaryPicIds" | "primaryPicId">,
): ObjectId[] {
  const ids = meeting.primaryPicIds?.length
    ? meeting.primaryPicIds
    : meeting.primaryPicId
      ? [meeting.primaryPicId]
      : [];
  return uniqueObjectIds(ids);
}

async function userMapFor(meetings: Meeting[]) {
  const ids = new Map<string, ObjectId>();
  for (const meeting of meetings) {
    if (meeting.createdBy)
      ids.set(meeting.createdBy.toString(), meeting.createdBy);
    for (const primaryPicId of meetingPrimaryPicIds(meeting)) {
      ids.set(primaryPicId.toString(), primaryPicId);
    }
    for (const picId of meeting.picIds ?? []) {
      ids.set(picId.toString(), picId);
    }
    for (const participantId of meeting.participantIds ?? []) {
      ids.set(participantId.toString(), participantId);
    }
  }
  const entries = await findUsersByIds([...ids.values()]);
  return new Map(
    entries.map((entry) => [entry._id?.toString() ?? "", summary(entry)]),
  );
}

function serialize(
  meeting: Meeting,
  actor: JwtPayload,
  users: Map<string, MeetingUserSummary>,
): MeetingResponse {
  const creatorId = meeting.createdBy?.toString() ?? "";
  const isOrganizer = creatorId === actor.userId;
  const canEdit = canEditMeeting(meeting, actor);
  const canCancel = canCancelMeeting(meeting, actor);
  const canDelete = canDeleteMeeting(meeting, actor);
  const primaryPicIds = meetingPrimaryPicIds(meeting);
  const primaryPics = primaryPicIds
    .map((id) => users.get(id.toString()))
    .filter((value): value is MeetingUserSummary => Boolean(value));
  const primaryPic = primaryPics[0];
  return {
    _id: meeting._id?.toString() ?? "",
    title: meeting.title,
    description: meeting.description ?? "",
    clientName: meeting.clientName?.trim() || null,
    mode: meeting.mode ?? null,
    location: meeting.location?.trim() || null,
    startAt: meeting.startAt.toISOString(),
    endAt: meeting.endAt.toISOString(),
    createdBy: users.get(creatorId) ?? null,
    primaryPicId: primaryPicIds[0]?.toString(),
    primaryPicIds: primaryPicIds.map((id) => id.toString()),
    picIds: (meeting.picIds ?? []).map((id) => id.toString()),
    pics: (meeting.picIds ?? [])
      .map((id) => users.get(id.toString()))
      .filter((value): value is MeetingUserSummary => Boolean(value)),
    ...(primaryPic ? { primaryPic } : {}),
    primaryPics,
    participants: (meeting.participantIds ?? [])
      .map((id) => users.get(id.toString()))
      .filter((value): value is MeetingUserSummary => Boolean(value)),
    participantIds: (meeting.participantIds ?? []).map((id) => id.toString()),
    manualInternalParticipants: meeting.manualInternalParticipants ?? [],
    meetingLink: meeting.meetingLink ?? null,
    additionalReminderEmails: meeting.additionalReminderEmails ?? [],
    calendarSequence: meeting.calendarSequence ?? 0,
    recurrenceGroupId: meeting.recurrenceGroupId ?? null,
    recurrenceRule: meeting.recurrenceRule ?? null,
    status: getMeetingStatus(meeting),
    cancelledAt: meeting.cancelledAt?.toISOString() ?? null,
    cancelledBy: meeting.cancelledBy?.toString() ?? null,
    cancellationReason: meeting.cancellationReason ?? null,
    createdAt: meeting.createdAt.toISOString(),
    updatedAt: meeting.updatedAt.toISOString(),
    canEdit,
    canCancel,
    canDelete,
    isOrganizer,
    involvesHighlightedUser: meetingInvolvesHighlightedUser(meeting),
  };
}

function hasDetailAccess(meeting: Meeting, actor: JwtPayload) {
  // Meetings are shared across RAMS staff accounts. These fallbacks keep legacy
  // callers and fixtures understandable even though all routes are internal.
  return (
    isInternalRole(actor) ||
    actor.role === "ADMIN" ||
    meeting.createdBy?.toString() === actor.userId ||
    (meeting.participantIds ?? []).some((id) => id.toString() === actor.userId)
  );
}

function calendarCreator(
  creator: MeetingUserSummary | undefined,
): MeetingCalendarCreator | null {
  if (!creator) return null;
  return {
    id: creator.id,
    ...(creator.displayName ? { displayName: creator.displayName } : {}),
    role: creator.role,
  };
}

function serializeCalendar(
  meeting: Meeting,
  actor: JwtPayload,
  users: Map<string, MeetingUserSummary>,
): MeetingCalendarResponse {
  const creatorId = meeting.createdBy?.toString() ?? "";
  const canViewDetails = hasDetailAccess(meeting, actor);
  const primaryPics = meetingPrimaryPicIds(meeting)
    .map((id) => users.get(id.toString()))
    .filter((value): value is MeetingUserSummary => Boolean(value));
  const primaryPicNames = primaryPics
    .map((pic) => pic.displayName ?? pic.fullName)
    .filter((value): value is string => Boolean(value));

  return {
    _id: meeting._id?.toString() ?? "",
    title: meeting.title,
    startAt: meeting.startAt.toISOString(),
    endAt: meeting.endAt.toISOString(),
    createdBy: calendarCreator(users.get(creatorId)),
    canViewDetails,
    status: getMeetingStatus(meeting),
    clientName: meeting.clientName?.trim() || null,
    mode: meeting.mode ?? null,
    location: meeting.location?.trim() || null,
    meetingLink: canViewDetails ? meeting.meetingLink?.trim() || null : null,
    involvesHighlightedUser: meetingInvolvesHighlightedUser(meeting),
    recurrenceGroupId: meeting.recurrenceGroupId ?? null,
    recurrenceRule: meeting.recurrenceRule ?? null,
    ...(primaryPicNames.length > 0
      ? {
          primaryPicName: primaryPicNames[0],
          primaryPicNames,
        }
      : {}),
    ...(canViewDetails && primaryPics.length > 0
      ? {
          primaryPics: primaryPics.map((pic) => ({
            id: pic.id,
            fullName: pic.fullName ?? pic.displayName ?? pic.email,
            email: pic.email,
          })),
        }
      : {}),
    ...(canViewDetails
      ? { participantCount: (meeting.participantIds ?? []).length }
      : {}),
  };
}

async function hydrate(meetings: Meeting[], actor: JwtPayload) {
  const users = await userMapFor(meetings);
  return meetings.map((meeting) => serialize(meeting, actor, users));
}

function assertCanView(meeting: Meeting, actor: JwtPayload) {
  if (hasDetailAccess(meeting, actor)) return;
  throw new HttpError(403, "You do not have access to this meeting");
}

function isAssignedPrimaryPic(meeting: Meeting, actor: JwtPayload) {
  return meetingPrimaryPicIds(meeting).some(
    (primaryPicId) => primaryPicId.toString() === actor.userId,
  );
}

function canEditMeeting(meeting: Meeting, actor: JwtPayload) {
  return (
    canManageOwnMeeting(actor) &&
    (actor.role === "ADMIN" ||
      meeting.createdBy?.toString() === actor.userId ||
      isAssignedPrimaryPic(meeting, actor))
  );
}

function canCancelMeeting(meeting: Meeting, actor: JwtPayload) {
  return (
    canManageOwnMeeting(actor) &&
    (actor.role === "ADMIN" || meeting.createdBy?.toString() === actor.userId)
  );
}

function canDeleteMeeting(meeting: Meeting, actor: JwtPayload) {
  return (
    canManageOwnMeeting(actor) &&
    (actor.role === "ADMIN" || meeting.createdBy?.toString() === actor.userId)
  );
}

function assertCanEdit(meeting: Meeting, actor: JwtPayload) {
  if (!canEditMeeting(meeting, actor)) {
    throw new HttpError(403, "You cannot change this meeting");
  }
}

function assertCanCancel(meeting: Meeting, actor: JwtPayload) {
  if (!canCancelMeeting(meeting, actor)) {
    throw new HttpError(
      403,
      "Only the meeting creator, an agenda coordinator, or an admin can perform this action",
    );
  }
}

function assertCanDelete(meeting: Meeting, actor: JwtPayload) {
  if (!canDeleteMeeting(meeting, actor)) {
    throw new HttpError(
      403,
      "Only the meeting creator or an admin can perform this action",
    );
  }
}

function assertCanCreateMeeting(actor: JwtPayload) {
  if (!canManageOwnMeeting(actor)) {
    throw new HttpError(403, "You cannot create meetings");
  }
}

export type MeetingConflictRecurrence = {
  frequency: "NONE" | "WEEKLY" | "MONTHLY";
  until?: string | null;
};

/**
 * Expands a create/conflict-check request into the concrete time windows that
 * must be free. Recurring series are materialized, so every occurrence window
 * is checked, not only the first date.
 */
export function conflictWindowsForMeeting(input: {
  startAt: Date;
  endAt: Date;
  recurrence?: MeetingConflictRecurrence;
}): MeetingOccurrence[] {
  assertMeetingWindow(input.startAt, input.endAt);

  const frequency = input.recurrence?.frequency ?? "NONE";
  if (frequency === "NONE") {
    return [{ startAt: input.startAt, endAt: input.endAt }];
  }

  const until = input.recurrence?.until?.trim();
  if (!until) {
    throw new HttpError(400, "Repeat until date is required");
  }

  return generateRecurringMeetingDates(input.startAt, input.endAt, {
    frequency,
    until,
  });
}

function meetingsOverlappingWindows(
  meetings: Meeting[],
  windows: MeetingOccurrence[],
): Meeting[] {
  return meetings.filter((meeting) =>
    windows.some(
      (window) =>
        meeting.startAt.getTime() < window.endAt.getTime() &&
        meeting.endAt.getTime() > window.startAt.getTime(),
    ),
  );
}

async function computeConflictsForWindows(options: {
  windows: MeetingOccurrence[];
  creatorId: ObjectId;
  picIds: ObjectId[];
  participantIds: ObjectId[];
  actor: JwtPayload;
  excludeId?: string;
}): Promise<MeetingConflict[]> {
  if (options.windows.length === 0) return [];

  for (const window of options.windows) {
    assertMeetingWindow(window.startAt, window.endAt);
  }

  let rangeStart = options.windows[0]!.startAt;
  let rangeEnd = options.windows[0]!.endAt;
  for (const window of options.windows) {
    if (window.startAt.getTime() < rangeStart.getTime()) {
      rangeStart = window.startAt;
    }
    if (window.endAt.getTime() > rangeEnd.getTime()) {
      rangeEnd = window.endAt;
    }
  }

  const userIds = uniqueObjectIds([
    options.creatorId,
    ...options.picIds,
    ...options.participantIds,
  ]);
  // One wide query covers the whole series, then each candidate is matched
  // against the individual occurrence windows so gaps between them do not
  // produce false conflicts.
  const overlaps = meetingsOverlappingWindows(
    await findOverlappingMeetings({
      startAt: rangeStart,
      endAt: rangeEnd,
      userIds,
      excludeId: options.excludeId,
    }),
    options.windows,
  );
  if (overlaps.length === 0) return [];

  const visibleOverlaps = overlaps.filter((meeting) =>
    hasDetailAccess(meeting, options.actor),
  );
  const users = await userMapFor(visibleOverlaps);
  const conflicts: MeetingConflict[] = visibleOverlaps.map((meeting) => ({
    busy: false,
    _id: meeting._id?.toString() ?? "",
    title: meeting.title,
    startAt: meeting.startAt.toISOString(),
    endAt: meeting.endAt.toISOString(),
    participants: uniqueObjectIds([
      ...(meeting.picIds ?? []),
      ...(meeting.participantIds ?? []),
    ])
      .map((id) => users.get(id.toString()))
      .filter((value): value is MeetingUserSummary => Boolean(value)),
  }));

  if (visibleOverlaps.length !== overlaps.length) {
    conflicts.push({ busy: true });
  }

  return conflicts;
}

async function computeConflicts(options: {
  startAt: Date;
  endAt: Date;
  creatorId: ObjectId;
  picIds: ObjectId[];
  participantIds: ObjectId[];
  actor: JwtPayload;
  excludeId?: string;
}): Promise<MeetingConflict[]> {
  return computeConflictsForWindows({
    windows: [{ startAt: options.startAt, endAt: options.endAt }],
    creatorId: options.creatorId,
    picIds: options.picIds,
    participantIds: options.participantIds,
    actor: options.actor,
    excludeId: options.excludeId,
  });
}

function normalizePicIds(ids: string[]): ObjectId[] {
  const parsed = ids.map(toObjectId);
  if (parsed.some((value) => value === null)) {
    throw new HttpError(400, "PICs must reference valid user accounts");
  }
  const values = parsed as ObjectId[];
  if (new Set(values.map((value) => value.toString())).size !== values.length) {
    throw new HttpError(400, "PIC list contains duplicate IDs");
  }
  return values;
}

function requirePrimaryPics(primaryPicIds: ObjectId[], picIds: ObjectId[]) {
  if (primaryPicIds.length === 0) {
    throw new HttpError(400, "At least one primary PIC is required");
  }
  if (
    !primaryPicIds.every((primaryPicId) =>
      picIds.some((picId) => picId.equals(primaryPicId)),
    )
  ) {
    throw new HttpError(400, "Primary PIC must be included in the PIC list");
  }
}

async function assertValidPics(ids: ObjectId[]) {
  if (ids.length === 0) return;

  const entries = await findUsersByIds(ids);
  const valid = new Set(
    entries
      .filter(
        (entry) =>
          entry.isActive && (entry.role === "ADMIN" || entry.role === "DOSEN"),
      )
      .map((entry) => entry._id?.toString()),
  );
  if (ids.some((id) => !valid.has(id.toString()))) {
    throw new HttpError(400, "PICs must be active internal accounts");
  }
}

async function creatorIdFor(actor: JwtPayload): Promise<ObjectId> {
  const creatorId = toObjectId(actor.userId);
  if (!creatorId) throw new HttpError(401, "Authentication required");
  return creatorId;
}

export async function getMeetings(
  actor: JwtPayload,
  range: { from?: Date; to?: Date },
) {
  if (range.from) assertDate(range.from, "Start of range");
  if (range.to) assertDate(range.to, "End of range");
  if (range.from && range.to && range.to.getTime() <= range.from.getTime()) {
    throw new HttpError(400, "Range end must be after range start");
  }

  const meetings = await findMeetingsForUser({
    userId: actor.userId,
    isAdmin: actor.role === "ADMIN",
    from: range.from,
    to: range.to,
  });
  return hydrate(meetings, actor);
}

export async function getMeetingCalendar(
  actor: JwtPayload,
  range: { from?: Date; to?: Date },
) {
  if (range.from) assertDate(range.from, "Start of range");
  if (range.to) assertDate(range.to, "End of range");
  if (range.from && range.to && range.to.getTime() <= range.from.getTime()) {
    throw new HttpError(400, "Range end must be after range start");
  }

  assertSharedAgendaAccess(actor);

  const meetings = await findMeetingsForCalendar(range);
  const users = await userMapFor(meetings);
  return meetings.map((meeting) => serializeCalendar(meeting, actor, users));
}

export async function getMeetingAgenda(
  actor: JwtPayload,
  options: {
    from?: Date;
    to?: Date;
    limit?: number;
    offset?: number;
  },
): Promise<{
  items: MeetingCalendarResponse[];
  pagination: {
    limit: number;
    offset: number;
    hasMore: boolean;
    nextOffset: number | null;
  };
}> {
  if (options.from) assertDate(options.from, "Start of range");
  if (options.to) assertDate(options.to, "End of range");
  if (
    options.from &&
    options.to &&
    options.to.getTime() <= options.from.getTime()
  ) {
    throw new HttpError(400, "Range end must be after range start");
  }

  assertSharedAgendaAccess(actor);

  const limit = Math.min(
    Math.max(Math.trunc(options.limit ?? SECURITY_LIMITS.maxPageSize), 1),
    SECURITY_LIMITS.maxPageSize,
  );
  const offset = Math.min(
    Math.max(Math.trunc(options.offset ?? 0), 0),
    SECURITY_LIMITS.maxPageNumber,
  );

  const meetings = await findMeetingsForAgenda({
    from: options.from,
    to: options.to,
    limit: limit + 1,
    offset,
  });
  const hasMore = meetings.length > limit;
  const page = hasMore ? meetings.slice(0, limit) : meetings;
  const users = await userMapFor(page);

  return {
    items: page.map((meeting) => serializeCalendar(meeting, actor, users)),
    pagination: {
      limit,
      offset,
      hasMore,
      nextOffset: hasMore ? offset + limit : null,
    },
  };
}

export async function getMeeting(id: string, actor: JwtPayload) {
  const meeting = await findMeetingById(id);
  if (!meeting) throw new HttpError(404, "Meeting not found");
  assertCanView(meeting, actor);
  const [response] = await hydrate([meeting], actor);
  return response;
}

export async function getMeetingCalendarIcs(
  id: string,
  actor: JwtPayload,
): Promise<string> {
  const meeting = await findMeetingById(id);
  if (!meeting) throw new HttpError(404, "Meeting not found");
  assertCanView(meeting, actor);

  const users = await userMapFor([meeting]);
  const organizerSummary = meeting.createdBy
    ? users.get(meeting.createdBy.toString())
    : undefined;
  const organizer: CalendarIcsPerson | null = organizerSummary
    ? {
        email: organizerSummary.email,
        name: organizerSummary.displayName ?? organizerSummary.fullName,
      }
    : null;

  const attendees: CalendarIcsPerson[] = [];
  for (const participantId of meeting.participantIds ?? []) {
    const participant = users.get(participantId.toString());
    if (!participant) continue;
    attendees.push({
      email: participant.email,
      name: participant.displayName ?? participant.fullName,
    });
  }
  for (const email of [
    ...(meeting.manualInternalParticipants ?? []),
    ...(meeting.additionalReminderEmails ?? []),
  ]) {
    attendees.push({ email });
  }

  return generateMeetingCalendarIcs({ meeting, organizer, attendees });
}

function normalizedCalendarText(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function hasCalendarRelevantChange(
  existing: Meeting,
  candidate: {
    title: string;
    description: string;
    startAt: Date;
    endAt: Date;
    location?: string | null;
    meetingLink?: string | null;
  },
): boolean {
  return (
    candidate.title !== existing.title ||
    normalizedCalendarText(candidate.description) !==
      normalizedCalendarText(existing.description) ||
    candidate.startAt.getTime() !== existing.startAt.getTime() ||
    candidate.endAt.getTime() !== existing.endAt.getTime() ||
    normalizedCalendarText(candidate.location) !==
      normalizedCalendarText(existing.location) ||
    normalizedCalendarText(candidate.meetingLink) !==
      normalizedCalendarText(existing.meetingLink)
  );
}

export async function createMeeting(
  input: CreateMeetingInput,
  actor: JwtPayload,
) {
  const normalizedInput = normalizeMeetingDetails(input);
  normalizedInput.additionalReminderEmails =
    (await withoutInternalRecipientEmails(
      normalizedInput.additionalReminderEmails,
    )) ?? [];
  assertMeetingWindow(normalizedInput.startAt, normalizedInput.endAt);
  assertCanCreateMeeting(actor);
  const creatorId = await creatorIdFor(actor);
  const primaryPicIds = normalizePicIds(
    mergedPrimaryPicIds(
      normalizedInput.primaryPicId,
      normalizedInput.primaryPicIds,
    ),
  );
  const picIds = normalizePicIds(normalizedInput.picIds);
  requirePrimaryPics(primaryPicIds, picIds);
  // Persist both the canonical multi-select field and the legacy first-PIC
  // field so older consumers keep working during rollout.
  normalizedInput.primaryPicIds = primaryPicIds.map((id) => id.toString());
  normalizedInput.primaryPicId = primaryPicIds[0]?.toString();
  await assertValidPics(picIds);
  const participantIds = normalizeParticipantIds(
    normalizedInput.participantIds,
    creatorId,
  );
  const manualParticipants = await resolveManualInternalParticipants({
    emails: normalizedInput.manualInternalParticipants,
    participantIds,
    creatorId,
  });
  normalizedInput.participantIds = manualParticipants.participantIds.map((id) =>
    id.toString(),
  );
  normalizedInput.manualInternalParticipants =
    manualParticipants.manualInternalParticipants;
  await assertValidParticipants(manualParticipants.participantIds);

  const recurrence = normalizedInput.recurrence ?? {
    frequency: "NONE" as const,
  };
  let rule: MeetingRecurrenceRule | null = null;
  let occurrences: MeetingOccurrence[] | null = null;
  if (recurrence.frequency !== "NONE") {
    if (!recurrence.until) {
      throw new HttpError(400, "Repeat until date is required");
    }
    rule = { frequency: recurrence.frequency, until: recurrence.until };
    occurrences = generateRecurringMeetingDates(
      normalizedInput.startAt,
      normalizedInput.endAt,
      rule,
    );
  }

  // Validate the whole series up front so a collision in any later occurrence
  // is surfaced before the documents are materialized.
  const conflicts = await computeConflictsForWindows({
    windows:
      occurrences ??
      conflictWindowsForMeeting({
        startAt: normalizedInput.startAt,
        endAt: normalizedInput.endAt,
      }),
    creatorId,
    picIds,
    participantIds: manualParticipants.participantIds,
    actor,
  });

  if (!occurrences || !rule) {
    const meeting = await createMeetingRecord(
      normalizedInput,
      creatorId,
      manualParticipants.participantIds,
    );
    await scheduleMeetingCalendarInvites(meeting);
    const [response] = await hydrate([meeting], actor);
    return {
      meeting: response,
      conflicts,
      recurrence: { groupId: null, occurrenceCount: 1 },
    };
  }

  const recurrenceGroupId = randomUUID();
  const meetings = await createMeetingSeriesRecord(
    normalizedInput,
    creatorId,
    manualParticipants.participantIds,
    occurrences,
    recurrenceGroupId,
    rule,
  );
  const primary = meetings[0];
  if (!primary) {
    throw new HttpError(500, "Failed to create recurring meetings");
  }
  const [response] = await hydrate([primary], actor);
  return {
    meeting: response,
    conflicts,
    recurrence: {
      groupId: recurrenceGroupId,
      occurrenceCount: meetings.length,
    },
  };
}

export async function updateMeeting(
  id: string,
  input: UpdateMeetingInput,
  actor: JwtPayload,
) {
  const existing = await findMeetingById(id);
  if (!existing) throw new HttpError(404, "Meeting not found");
  assertCanEdit(existing, actor);

  if (
    input.expectedUpdatedAt &&
    input.expectedUpdatedAt.getTime() !== existing.updatedAt.getTime()
  ) {
    throw new HttpError(
      409,
      "The meeting changed before it could be updated. Reload and try again",
    );
  }

  const startAt = input.startAt ?? existing.startAt;
  const endAt = input.endAt ?? existing.endAt;
  assertMeetingWindow(startAt, endAt);

  const creatorId = existing.createdBy;
  const picAssignmentUpdated =
    input.primaryPicId !== undefined ||
    input.primaryPicIds !== undefined ||
    input.picIds !== undefined;
  let primaryPicIds =
    input.primaryPicIds !== undefined
      ? normalizePicIds(input.primaryPicIds)
      : input.primaryPicId !== undefined
        ? normalizePicIds([input.primaryPicId])
        : meetingPrimaryPicIds(existing);
  let picIds =
    input.picIds === undefined
      ? [...(existing.picIds ?? [])]
      : normalizePicIds(input.picIds);
  if (picAssignmentUpdated && input.picIds === undefined) {
    // A primary PIC must also be a member of the general PIC list. Add newly
    // selected primary PICs without dropping existing regular PICs.
    picIds = uniqueObjectIds([...primaryPicIds, ...picIds]);
  }
  if (picAssignmentUpdated) {
    requirePrimaryPics(primaryPicIds, picIds);
    await assertValidPics(picIds);
  }

  const participantIds = normalizeParticipantIds(
    input.participantIds === undefined
      ? (existing.participantIds ?? []).map((id) => id.toString())
      : input.participantIds,
    creatorId,
  );
  const resolvedParticipants = await resolveManualInternalParticipants({
    emails:
      input.manualInternalParticipants ??
      existing.manualInternalParticipants ??
      [],
    participantIds,
    creatorId,
  });
  const participantAssignmentUpdated =
    input.participantIds !== undefined ||
    input.manualInternalParticipants !== undefined ||
    resolvedParticipants.participantIds.length !== participantIds.length;
  if (participantAssignmentUpdated) {
    await assertValidParticipants(resolvedParticipants.participantIds);
  }

  const conflicts = await computeConflicts({
    startAt,
    endAt,
    creatorId,
    picIds,
    participantIds: resolvedParticipants.participantIds,
    actor,
    excludeId: id,
  });

  const additionalReminderEmails =
    input.additionalReminderEmails === undefined
      ? existing.additionalReminderEmails
      : await withoutInternalRecipientEmails(input.additionalReminderEmails);
  const candidate = normalizeMeetingDetails({
    ...existing,
    title: input.title ?? existing.title,
    description: input.description ?? existing.description,
    clientName:
      input.clientName === undefined ? existing.clientName : input.clientName,
    mode: input.mode === undefined ? existing.mode : input.mode,
    location: input.location === undefined ? existing.location : input.location,
    startAt,
    endAt,
    primaryPicId: primaryPicIds[0],
    primaryPicIds,
    picIds,
    participantIds: resolvedParticipants.participantIds,
    manualInternalParticipants:
      resolvedParticipants.manualInternalParticipants,
    meetingLink:
      input.meetingLink === undefined
        ? existing.meetingLink
        : (input.meetingLink ?? null),
    additionalReminderEmails,
  });
  const normalizedInput: UpdateMeetingInput = {
    ...input,
    ...(picAssignmentUpdated
      ? {
          primaryPicId: primaryPicIds[0]?.toString(),
          primaryPicIds: primaryPicIds.map((id) => id.toString()),
          picIds: picIds.map((id) => id.toString()),
        }
      : {}),
    ...(input.clientName !== undefined
      ? { clientName: candidate.clientName ?? null }
      : {}),
    manualInternalParticipants:
      candidate.manualInternalParticipants ?? [],
    ...(input.mode !== undefined ? { mode: candidate.mode ?? undefined } : {}),
    ...(input.additionalReminderEmails !== undefined
      ? { additionalReminderEmails: candidate.additionalReminderEmails }
      : {}),
    ...(input.location !== undefined ||
    input.mode !== undefined ||
    input.meetingLink !== undefined
      ? { location: candidate.location ?? null }
      : {}),
    ...(input.location !== undefined ||
    input.mode !== undefined ||
    input.meetingLink !== undefined
      ? { meetingLink: candidate.meetingLink ?? null }
      : {}),
  };
  const calendarSequence = hasCalendarRelevantChange(existing, candidate)
    ? (existing.calendarSequence ?? 0) + 1
    : undefined;
  const updated = await updateMeetingRecord(
    id,
    normalizedInput,
    participantAssignmentUpdated
      ? resolvedParticipants.participantIds
      : undefined,
    input.expectedUpdatedAt,
    calendarSequence,
  );
  if (!updated) {
    throw new HttpError(
      409,
      "The meeting changed before it could be updated. Reload and try again",
    );
  }

  await scheduleMeetingCalendarInvites(updated);
  const [response] = await hydrate([updated], actor);
  return { meeting: response, conflicts };
}

function actorObjectId(actor: JwtPayload): ObjectId {
  const id = toObjectId(actor.userId);
  if (!id) throw new HttpError(401, "Authentication required");
  return id;
}

export async function cancelMeeting(
  id: string,
  input: CancelMeetingInput,
  actor: JwtPayload,
) {
  const existing = await findMeetingById(id);
  if (!existing) throw new HttpError(404, "Meeting not found");
  assertCanCancel(existing, actor);
  if (existing.cancelledAt) {
    throw new HttpError(409, "Meeting is already cancelled");
  }

  const cancelledAt = new Date();
  assertMeetingNotEnded(existing, cancelledAt);

  const reason = input.reason?.trim() || undefined;

  const updated = await cancelMeetingRecord(
    id,
    cancelledAt,
    actorObjectId(actor),
    reason,
  );
  if (!updated) {
    const current = await findMeetingById(id);
    if (current && !current.cancelledAt) {
      assertMeetingNotEnded(current, cancelledAt);
    }
    throw new HttpError(409, "Meeting is already cancelled");
  }

  await scheduleMeetingCalendarInvites(updated);
  const [response] = await hydrate([updated], actor);
  return response;
}

export type MeetingDeleteScope = "single" | "series";

export async function deleteMeeting(
  id: string,
  actor: JwtPayload,
  scope: MeetingDeleteScope = "single",
): Promise<number> {
  const existing = await findMeetingById(id);
  if (!existing) throw new HttpError(404, "Meeting not found");
  assertCanDelete(existing, actor);

  if (scope === "series" && existing.recurrenceGroupId) {
    const deleted = await deleteMeetingsByRecurrenceGroup(
      existing.recurrenceGroupId,
    );
    if (deleted === 0) throw new HttpError(404, "Meeting not found");
    return deleted;
  }

  const deleted = await deleteMeetingRecord(id);
  if (!deleted) throw new HttpError(404, "Meeting not found");
  await scheduleMeetingCalendarInvites(existing, { deleted: true });
  return 1;
}

export async function checkConflicts(
  input: ConflictCheckInput,
  actor: JwtPayload,
) {
  let creatorId: ObjectId;
  if (input.excludeId) {
    const existing = await findMeetingById(input.excludeId);
    if (!existing) throw new HttpError(404, "Meeting not found");
    assertCanView(existing, actor);
    creatorId = existing.createdBy;
  } else {
    creatorId = await creatorIdFor(actor);
  }

  const participantIds = normalizeParticipantIds(
    input.participantIds,
    creatorId,
  );
  await assertValidParticipants(participantIds);
  const picIds = normalizePicIds(input.picIds ?? []);
  await assertValidPics(picIds);

  const windows = conflictWindowsForMeeting({
    startAt: input.startAt,
    endAt: input.endAt,
    recurrence: input.recurrence,
  });

  return computeConflictsForWindows({
    windows,
    creatorId,
    picIds,
    participantIds,
    actor,
    excludeId: input.excludeId,
  });
}
