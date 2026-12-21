import { MongoServerError, type Collection, type IndexDescription } from "mongodb";

import { getDatabase } from "../../config/database.js";
import {
  MEETING_INVITE_COLLECTION,
  type MeetingCalendarInvite,
} from "./meeting-invite.types.js";

export const MEETING_INVITE_INDEX_SPECS = [
  {
    name: "meeting_invite_recipient_unique",
    key: { meetingId: 1, recipientEmail: 1 },
    unique: true,
  },
  {
    name: "meeting_invite_due_index",
    key: { status: 1, nextAttemptAt: 1 },
  },
] as const;

export function getMeetingInvitesCollection(): Collection<MeetingCalendarInvite> {
  return getDatabase().collection<MeetingCalendarInvite>(
    MEETING_INVITE_COLLECTION,
  );
}

export async function createMeetingInviteIndexes(
  collection: Collection<MeetingCalendarInvite> = getMeetingInvitesCollection(),
): Promise<void> {
  let existing: IndexDescription[] = [];
  try {
    existing = await collection.indexes();
  } catch (error) {
    // Code 26: the collection does not exist yet.
    if (!(error instanceof MongoServerError && error.code === 26)) throw error;
  }

  const names = new Set(existing.map((index) => index.name));
  for (const spec of MEETING_INVITE_INDEX_SPECS) {
    if (names.has(spec.name)) continue;
    await collection.createIndex(spec.key, {
      name: spec.name,
      ...("unique" in spec && spec.unique ? { unique: true } : {}),
    });
  }

  console.log("Meeting invite indexes verified");
}
