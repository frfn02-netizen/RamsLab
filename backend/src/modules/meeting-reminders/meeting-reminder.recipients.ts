import { ObjectId } from "mongodb";

import {
  findReminderContactsByIds,
  findUsersByIds,
} from "../users/user.repository.js";
import type { UserReminderContact } from "../users/user.types.js";
import type { Meeting } from "../meetings/meeting.types.js";
import type { MeetingReminderRecipient } from "./meeting-reminder.types.js";

type ReminderMeeting = Pick<
  Meeting,
  | "_id"
  | "createdBy"
  | "participantIds"
  | "manualInternalParticipants"
  | "additionalReminderEmails"
  | "primaryPicId"
  | "primaryPicIds"
>;
type EligibleRole = "ADMIN" | "DOSEN";

const EXTRA_RECIPIENT_PREFIX = "email:";
const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

function isEligibleRole(
  role: UserReminderContact["role"],
): role is EligibleRole {
  return role === "ADMIN" || role === "DOSEN";
}

function displayNameFor(entry: UserReminderContact): string {
  const fallback = entry.email.split("@", 1)[0] || entry.email;
  return entry.displayName?.trim() || fallback;
}

export function filterEligibleReminderRecipients(
  entries: UserReminderContact[],
): MeetingReminderRecipient[] {
  const seen = new Set<string>();
  const recipients: MeetingReminderRecipient[] = [];

  for (const entry of entries) {
    if (!entry._id || !entry.isActive || !isEligibleRole(entry.role)) {
      continue;
    }

    const userId = entry._id.toString();
    if (seen.has(userId)) continue;
    seen.add(userId);

    recipients.push({
      userId,
      email: entry.email,
      displayName: displayNameFor(entry),
      role: entry.role,
    });
  }

  return recipients.sort((left, right) =>
    left.userId.localeCompare(right.userId),
  );
}

export function meetingReminderUserIds(meeting: ReminderMeeting): ObjectId[] {
  const seen = new Set<string>();
  const ids: ObjectId[] = [];

  for (const id of [meeting.createdBy, ...(meeting.participantIds ?? [])]) {
    if (!id) continue;
    const key = id.toString();
    if (seen.has(key)) continue;
    seen.add(key);
    ids.push(id);
  }

  return ids;
}

export async function resolveMeetingReminderRecipients(
  meeting: ReminderMeeting,
): Promise<MeetingReminderRecipient[]> {
  const entries = await findReminderContactsByIds(
    meetingReminderUserIds(meeting),
  );
  const recipients = filterEligibleReminderRecipients(entries);

  // Deduplicate against the active ADMIN/DOSEN addresses already resolved for
  // this meeting so nobody receives the same reminder twice.
  const seen = new Set(
    recipients.map((recipient) => recipient.email.trim().toLowerCase()),
  );
  const emailOnlyCandidates = [
    ...(meeting.manualInternalParticipants ?? []),
    ...(meeting.additionalReminderEmails ?? []),
  ];
  for (const candidate of emailOnlyCandidates) {
    const email = candidate.trim().toLowerCase();
    if (!email || seen.has(email) || !EMAIL_PATTERN.test(email)) continue;
    seen.add(email);
    recipients.push({
      userId: `${EXTRA_RECIPIENT_PREFIX}${email}`,
      email,
      displayName: email,
      role: "DOSEN",
    });
  }

  return recipients.sort((left, right) =>
    left.userId.localeCompare(right.userId),
  );
}

export async function resolveEligibleReminderRecipient(
  meeting: ReminderMeeting,
  userId: string,
): Promise<MeetingReminderRecipient | null> {
  if (userId.startsWith(EXTRA_RECIPIENT_PREFIX)) {
    const email = userId.slice(EXTRA_RECIPIENT_PREFIX.length);
    const stillListed = [
      ...(meeting.manualInternalParticipants ?? []),
      ...(meeting.additionalReminderEmails ?? []),
    ].some((candidate) => candidate.trim().toLowerCase() === email);
    if (!stillListed || !EMAIL_PATTERN.test(email)) return null;
    return {
      userId,
      email,
      displayName: email,
      role: "DOSEN",
    };
  }

  if (!ObjectId.isValid(userId)) return null;

  const isCreator = meeting.createdBy?.toString() === userId;
  const isParticipant = (meeting.participantIds ?? []).some(
    (id) => id.toString() === userId,
  );

  if (!isCreator && !isParticipant) return null;

  const [entry] = await findReminderContactsByIds([new ObjectId(userId)]);
  if (!entry) return null;

  return filterEligibleReminderRecipients([entry])[0] ?? null;
}

export async function resolveMeetingOrganizerContact(
  meeting: ReminderMeeting,
): Promise<{ name: string; email?: string }> {
  if (!meeting.createdBy) return { name: "RAMS" };

  const [entry] = await findUsersByIds([meeting.createdBy]);
  if (!entry) return { name: "RAMS" };
  return { name: displayNameFor(entry), email: entry.email };
}

export async function resolveMeetingOrganizerName(
  meeting: ReminderMeeting,
): Promise<string> {
  return (await resolveMeetingOrganizerContact(meeting)).name;
}

/**
 * Resolves every primary PIC display name for the reminder email. Legacy
 * documents that only store `primaryPicId` are normalized to a one-item list.
 */
export async function resolveMeetingPrimaryPicNames(
  meeting: ReminderMeeting,
): Promise<string[]> {
  const ids = meeting.primaryPicIds?.length
    ? meeting.primaryPicIds
    : meeting.primaryPicId
      ? [meeting.primaryPicId]
      : [];
  if (ids.length === 0) return [];

  const entries = await findUsersByIds(ids);
  const byId = new Map(
    entries.map((entry) => [entry._id?.toString() ?? "", entry]),
  );
  return ids
    .map((id) => byId.get(id.toString()))
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
    .map(displayNameFor);
}
