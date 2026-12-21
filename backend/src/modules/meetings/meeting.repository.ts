import { Collection, ObjectId, type Filter } from "mongodb";
import { getDatabase } from "../../config/database.js";
import { SECURITY_LIMITS } from "../../config/security.js";
import type {
  CreateMeetingInput,
  UpdateMeetingInput,
} from "./meeting.schema.js";
import type {
  MeetingOccurrence,
  MeetingRecurrenceRule,
} from "./meeting.recurrence.js";
import type { Meeting } from "./meeting.types.js";

const MEETINGS_COLLECTION = "meetings";

export function getMeetingsCollection(): Collection<Meeting> {
  return getDatabase().collection<Meeting>(MEETINGS_COLLECTION);
}

export function toObjectId(value: string): ObjectId | null {
  return ObjectId.isValid(value) ? new ObjectId(value) : null;
}

export async function findMeetingsForUser(options: {
  userId: string;
  isAdmin: boolean;
  from?: Date;
  to?: Date;
}): Promise<Meeting[]> {
  const filter: Filter<Meeting> = {};

  if (!options.isAdmin) {
    const userId = toObjectId(options.userId);
    if (!userId) return [];
    filter.$or = [{ createdBy: userId }, { participantIds: userId }];
  }

  if (options.to) filter.startAt = { $lt: options.to };
  if (options.from) filter.endAt = { $gt: options.from };

  return getMeetingsCollection()
    .find(filter)
    .sort({ startAt: 1 })
    .limit(SECURITY_LIMITS.maxListResults)
    .toArray();
}

export async function findMeetingsForCalendar(options: {
  from?: Date;
  to?: Date;
}): Promise<Meeting[]> {
  const filter: Filter<Meeting> = {};
  if (options.to) filter.startAt = { $lt: options.to };
  if (options.from) filter.endAt = { $gt: options.from };

  return getMeetingsCollection()
    .find(filter)
    .sort({ startAt: 1 })
    .limit(SECURITY_LIMITS.maxListResults)
    .toArray();
}

export async function findMeetingsForAgenda(options: {
  from?: Date;
  to?: Date;
  limit: number;
  offset: number;
}): Promise<Meeting[]> {
  const filter: Filter<Meeting> = {};
  if (options.to) filter.startAt = { $lt: options.to };
  if (options.from) filter.endAt = { $gt: options.from };

  return getMeetingsCollection()
    .find(filter)
    .sort({ startAt: 1 })
    .skip(options.offset)
    .limit(options.limit)
    .toArray();
}

export async function findMeetingById(id: string): Promise<Meeting | null> {
  const objectId = toObjectId(id);
  if (!objectId) return null;
  return getMeetingsCollection().findOne({ _id: objectId });
}

export async function findOverlappingMeetings(options: {
  startAt: Date;
  endAt: Date;
  userIds: ObjectId[];
  excludeId?: string;
}): Promise<Meeting[]> {
  if (options.userIds.length === 0) return [];

  const filter: Filter<Meeting> = {
    $and: [
      { startAt: { $lt: options.endAt } },
      { endAt: { $gt: options.startAt } },
      {
        $or: [
          { createdBy: { $in: options.userIds } },
          { participantIds: { $in: options.userIds } },
          { picIds: { $in: options.userIds } },
        ],
      },
      {
        cancelledAt: { $exists: false },
      },
    ],
  };

  const excludeId = options.excludeId ? toObjectId(options.excludeId) : null;
  if (excludeId) filter._id = { $ne: excludeId };

  return getMeetingsCollection()
    .find(filter)
    .sort({ startAt: 1 })
    .limit(SECURITY_LIMITS.maxArrayEntries)
    .toArray();
}

function buildMeetingDocument(
  input: CreateMeetingInput,
  creatorId: ObjectId,
  participantIds: ObjectId[],
  options: {
    startAt: Date;
    endAt: Date;
    recurrenceGroupId: string | null;
    recurrenceRule: MeetingRecurrenceRule | null;
    now: Date;
  },
): Meeting {
  const primaryPicIds = (
    input.primaryPicIds?.length
      ? input.primaryPicIds
      : input.primaryPicId
        ? [input.primaryPicId]
        : []
  )
    .map(toObjectId)
    .filter((id): id is ObjectId => id !== null);
  const picIds = (input.picIds ?? [])
    .map(toObjectId)
    .filter((id): id is ObjectId => id !== null);

  return {
    title: input.title,
    description: input.description,
    clientName: input.clientName ?? null,
    mode: input.mode,
    location: input.location ?? null,
    startAt: options.startAt,
    endAt: options.endAt,
    createdBy: creatorId,
    primaryPicId: primaryPicIds[0],
    primaryPicIds:
      primaryPicIds.length > 0 ? primaryPicIds : undefined,
    picIds: picIds.length > 0 ? picIds : undefined,
    participantIds,
    manualInternalParticipants: input.manualInternalParticipants ?? [],
    meetingLink: input.meetingLink ?? null,
    additionalReminderEmails: input.additionalReminderEmails ?? [],
    calendarSequence: 0,
    recurrenceGroupId: options.recurrenceGroupId,
    recurrenceRule: options.recurrenceRule,
    createdAt: options.now,
    updatedAt: options.now,
  };
}

export async function createMeeting(
  input: CreateMeetingInput,
  creatorId: ObjectId,
  participantIds: ObjectId[],
): Promise<Meeting> {
  const meeting = buildMeetingDocument(input, creatorId, participantIds, {
    startAt: input.startAt,
    endAt: input.endAt,
    recurrenceGroupId: null,
    recurrenceRule: null,
    now: new Date(),
  });
  const result = await getMeetingsCollection().insertOne(meeting);
  return { ...meeting, _id: result.insertedId };
}

/**
 * Inserts every materialized occurrence in one batch so a series cannot be
 * created halfway through a request.
 */
export async function createMeetingSeries(
  input: CreateMeetingInput,
  creatorId: ObjectId,
  participantIds: ObjectId[],
  occurrences: MeetingOccurrence[],
  recurrenceGroupId: string,
  recurrenceRule: MeetingRecurrenceRule,
): Promise<Meeting[]> {
  const now = new Date();
  const documents = occurrences.map((occurrence) =>
    buildMeetingDocument(input, creatorId, participantIds, {
      startAt: occurrence.startAt,
      endAt: occurrence.endAt,
      recurrenceGroupId,
      recurrenceRule,
      now,
    }),
  );
  const result = await getMeetingsCollection().insertMany(documents);
  return documents.map((document, index) => ({
    ...document,
    _id: result.insertedIds[index],
  }));
}

export async function updateMeeting(
  id: string,
  input: UpdateMeetingInput,
  participantIds: ObjectId[] | undefined,
  expectedUpdatedAt?: Date,
  calendarSequence?: number,
): Promise<Meeting | null> {
  const objectId = toObjectId(id);
  if (!objectId) return null;

  const set: Partial<Meeting> = { updatedAt: new Date() };
  if (calendarSequence !== undefined) set.calendarSequence = calendarSequence;
  if (input.title !== undefined) set.title = input.title;
  if (input.description !== undefined) set.description = input.description;
  if (input.clientName !== undefined) set.clientName = input.clientName;
  if (input.mode !== undefined) set.mode = input.mode;
  if (input.location !== undefined) set.location = input.location;
  if (input.startAt !== undefined) set.startAt = input.startAt;
  if (input.endAt !== undefined) set.endAt = input.endAt;
  if (input.meetingLink !== undefined)
    set.meetingLink = input.meetingLink || null;
  if (input.manualInternalParticipants !== undefined)
    set.manualInternalParticipants = input.manualInternalParticipants;
  if (input.additionalReminderEmails !== undefined)
    set.additionalReminderEmails = input.additionalReminderEmails;
  if (participantIds !== undefined) set.participantIds = participantIds;
  if (input.primaryPicIds !== undefined) {
    const primaryPicIds = input.primaryPicIds
      .map(toObjectId)
      .filter((id): id is ObjectId => id !== null);
    set.primaryPicIds = primaryPicIds;
    set.primaryPicId = primaryPicIds[0];
  } else if (input.primaryPicId !== undefined) {
    const primaryPicId = toObjectId(input.primaryPicId) ?? undefined;
    set.primaryPicId = primaryPicId;
    set.primaryPicIds = primaryPicId ? [primaryPicId] : [];
  }
  if (input.picIds !== undefined) {
    set.picIds = input.picIds
      .map(toObjectId)
      .filter((id): id is ObjectId => id !== null);
  }

  // Legacy documents may still contain removed fields. Strip them on write so
  // stale visibility, audit, attachment, and additional-PIC data does not
  // survive a legitimate update.
  const update: Parameters<Collection<Meeting>["findOneAndUpdate"]>[1] = {
    $set: set,
    $unset: {
      visibility: "",
      auditHistory: "",
      additionalPics: "",
      attachments: "",
    },
  };

  return getMeetingsCollection().findOneAndUpdate(
    {
      _id: objectId,
      ...(expectedUpdatedAt ? { updatedAt: expectedUpdatedAt } : {}),
    },
    update,
    { returnDocument: "after" },
  );
}

export async function cancelMeeting(
  id: string,
  cancelledAt: Date,
  cancelledBy: ObjectId,
  reason: string | undefined,
): Promise<Meeting | null> {
  const objectId = toObjectId(id);
  if (!objectId) return null;

  const set: Partial<Meeting> = {
    cancelledAt,
    cancelledBy,
    updatedAt: cancelledAt,
  };
  if (reason) set.cancellationReason = reason;

  return getMeetingsCollection().findOneAndUpdate(
    {
      _id: objectId,
      cancelledAt: { $exists: false },
      endAt: { $gt: cancelledAt },
    },
    {
      $set: set,
      $inc: { calendarSequence: 1 },
      $unset: {
        visibility: "",
        auditHistory: "",
        additionalPics: "",
        attachments: "",
      },
    },
    { returnDocument: "after" },
  );
}

export async function deleteMeeting(id: string): Promise<boolean> {
  const objectId = toObjectId(id);
  if (!objectId) return false;
  const result = await getMeetingsCollection().deleteOne({ _id: objectId });
  return result.deletedCount === 1;
}

export async function deleteMeetingsByRecurrenceGroup(
  recurrenceGroupId: string,
): Promise<number> {
  const result = await getMeetingsCollection().deleteMany({
    recurrenceGroupId,
  });
  return result.deletedCount;
}

// ========================================
// ACCOUNT DELETION SUPPORT
// ========================================

/** Every meeting field that stores a user id. */
export function meetingsReferencingUserFilter(userId: ObjectId): Filter<Meeting> {
  return {
    $or: [
      { createdBy: userId },
      { primaryPicId: userId },
      { primaryPicIds: userId },
      { picIds: userId },
      { organizerId: userId },
      { delegatedUserIds: userId },
      { participantIds: userId },
      { cancelledBy: userId },
    ],
  };
}

/**
 * True when removing `userId` would leave a meeting without any primary PIC or
 * without any PIC. Such meetings must be reassigned before the account goes,
 * because the edit form rejects a meeting with no PIC.
 */
export function meetingLosesAllPics(
  meeting: Pick<Meeting, "primaryPicId" | "primaryPicIds" | "picIds">,
  userId: ObjectId,
): boolean {
  const primary = meeting.primaryPicIds?.length
    ? meeting.primaryPicIds
    : meeting.primaryPicId
      ? [meeting.primaryPicId]
      : [];
  const pics = meeting.picIds ?? [];
  const leavesNone = (ids: ObjectId[]) =>
    ids.some((id) => id.equals(userId)) &&
    ids.every((id) => id.equals(userId));
  return leavesNone(primary) || leavesNone(pics);
}

export interface UserMeetingReferenceSummary {
  total: number;
  upcoming: number;
  created: number;
  /** Upcoming, not cancelled meetings where the user is the only (primary) PIC. */
  blocking: Pick<Meeting, "_id" | "title" | "startAt">[];
}

export async function summarizeUserMeetingReferences(
  userId: ObjectId,
  now = new Date(),
): Promise<UserMeetingReferenceSummary> {
  const collection = getMeetingsCollection();
  const filter = meetingsReferencingUserFilter(userId);
  const upcomingFilter: Filter<Meeting> = {
    ...filter,
    endAt: { $gt: now },
    cancelledAt: { $exists: false },
  };

  const [total, upcoming, created, picCandidates] = await Promise.all([
    collection.countDocuments(filter),
    collection.countDocuments(upcomingFilter),
    collection.countDocuments({ createdBy: userId }),
    collection
      .find(
        {
          endAt: { $gt: now },
          cancelledAt: { $exists: false },
          $or: [
            { primaryPicId: userId },
            { primaryPicIds: userId },
            { picIds: userId },
          ],
        },
        {
          projection: {
            title: 1,
            startAt: 1,
            primaryPicId: 1,
            primaryPicIds: 1,
            picIds: 1,
          },
        },
      )
      .sort({ startAt: 1 })
      .limit(SECURITY_LIMITS.maxListResults)
      .toArray(),
  ]);

  return {
    total,
    upcoming,
    created,
    blocking: picCandidates
      .filter((meeting) => meetingLosesAllPics(meeting, userId))
      .map(({ _id, title, startAt }) => ({ _id, title, startAt })),
  };
}

/**
 * Removes a deleted account from every meeting role list. `createdBy` and
 * `cancelledBy` are kept as historical references; the API already renders a
 * missing creator as null, and only admins can edit such a meeting afterwards.
 */
export async function removeUserFromMeetings(userId: ObjectId): Promise<number> {
  const collection = getMeetingsCollection();
  const now = new Date();
  const touched = await collection.distinct("_id", {
    $or: [
      { primaryPicId: userId },
      { primaryPicIds: userId },
      { picIds: userId },
      { organizerId: userId },
      { delegatedUserIds: userId },
      { participantIds: userId },
    ],
  });
  if (touched.length === 0) return 0;

  await collection.updateMany({ _id: { $in: touched } }, {
    $pull: {
      primaryPicIds: userId,
      picIds: userId,
      delegatedUserIds: userId,
      participantIds: userId,
    },
    $set: { updatedAt: now },
  } as never);
  await collection.updateMany(
    { _id: { $in: touched }, primaryPicId: userId },
    { $unset: { primaryPicId: "" } },
  );
  await collection.updateMany(
    { _id: { $in: touched }, organizerId: userId },
    { $unset: { organizerId: "" } },
  );

  return touched.length;
}
