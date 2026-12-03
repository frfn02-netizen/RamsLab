import "dotenv/config";
import { basename } from "node:path";
import { ObjectId } from "mongodb";

import { connectDatabase, getDatabase } from "../config/database.js";
import { getDosenCollection } from "../modules/dosen/dosen.repository.js";
import { MEETING_REMINDER_COLLECTION } from "../modules/meeting-reminders/meeting-reminder.constants.js";
import type { MeetingReminderDelivery } from "../modules/meeting-reminders/meeting-reminder.types.js";
import { getMeetingsCollection } from "../modules/meetings/meeting.repository.js";
import { createMeetingSchema } from "../modules/meetings/meeting.schema.js";
import type {
  Meeting,
  MeetingMode,
} from "../modules/meetings/meeting.types.js";
import { getUsersCollection } from "../modules/users/user.repository.js";
import { USER_ROLES, type UserRole } from "../modules/users/user.types.js";

/**
 * Dev-only fixtures for the Meetings workspace. The December 2026 dates are
 * pinned so the calendar demo is deterministic, and every document carries the
 * `[DUMMY] ` title prefix so it can be identified and removed safely.
 */
const DUMMY_TITLE_PREFIX = "[DUMMY] ";
const DUMMY_TITLE_PATTERN = /^\[DUMMY\] /;
const SEED_YEAR = 2026;
const SEED_MONTH_DAY_PREFIX = `${SEED_YEAR}-12`;
const SEED_TIMEZONE_OFFSET = "+07:00";

interface SeedUser {
  _id: ObjectId;
  email: string;
  displayName?: string;
  role: UserRole;
  isLecturer: boolean;
}

interface DummyMeetingDefinition {
  subject: string;
  description: string;
  clientName: string;
  mode: MeetingMode;
  location: string | null;
  meetingLink: string | null;
  day: number;
  start: string;
  end: string;
}

const DUMMY_MEETINGS: DummyMeetingDefinition[] = [
  {
    subject: "Hydrodynamics Lab Progress Review",
    description:
      "Review the latest resistance and seakeeping test results with the hydrodynamics team and agree on the next tank-test window.",
    clientName: "RAMS Hydrodynamics Lab",
    mode: "OFFLINE",
    location: "RAMS Meeting Room 2.01",
    meetingLink: null,
    day: 2,
    start: "09:00",
    end: "10:00",
  },
  {
    subject: "Ship Structure Reliability Sync",
    description:
      "Weekly sync on fatigue-life modelling, weld inspection findings, and the structural reliability dashboard.",
    clientName: "RAMS Ship Structures Group",
    mode: "ONLINE",
    location: null,
    meetingLink: "https://meet.google.com/dummy-struct-sync",
    day: 2,
    start: "11:00",
    end: "12:30",
  },
  {
    subject: "Maritime Safety Data Review",
    description:
      "Walk through the latest incident dataset, clean up outstanding anomalies, and confirm the safety indicator baseline.",
    clientName: "RAMS Maritime Safety Unit",
    mode: "OFFLINE",
    location: "RAMS Seminar Room 1.03",
    meetingLink: null,
    day: 2,
    start: "14:00",
    end: "15:00",
  },
  {
    subject: "Risk Assessment Model Walkthrough",
    description:
      "Demonstrate the updated risk model, calibrate the consequence parameters, and collect feedback from the reliability team.",
    clientName: "RAMS Risk & Reliability Lab",
    mode: "ONLINE",
    location: null,
    meetingLink: "https://zoom.us/j/91234567890",
    day: 4,
    start: "10:00",
    end: "11:00",
  },
  {
    subject: "Vessel Collision Case Study",
    description:
      "Review the collision case study assumptions, traffic density inputs, and the resulting avoidance-factor estimates.",
    clientName: "RAMS Navigation Safety Lab",
    mode: "OFFLINE",
    location: "RAMS Discussion Room 3.02",
    meetingLink: null,
    day: 4,
    start: "13:30",
    end: "15:00",
  },
  {
    subject: "Port Resilience Workshop",
    description:
      "Half-day working session on port disruption scenarios, recovery metrics, and the resilience assessment checklist.",
    clientName: "RAMS Port & Terminal Resilience Group",
    mode: "OFFLINE",
    location: "RAMS Workshop Room 2.04",
    meetingLink: null,
    day: 8,
    start: "09:30",
    end: "11:00",
  },
  {
    subject: "LNG Terminal Safety Briefing",
    description:
      "Brief the team on the LNG terminal safety review, including hazard zones and the updated emergency response flow.",
    clientName: "RAMS LNG Safety Programme",
    mode: "ONLINE",
    location: null,
    meetingLink: "https://meet.google.com/dummy-lng-brief",
    day: 11,
    start: "14:00",
    end: "15:30",
  },
  {
    subject: "Human Factors in Navigation Review",
    description:
      "Discuss bridge-crew workload findings, human error contributors, and candidate mitigations for the navigation study.",
    clientName: "RAMS Human Factors Lab",
    mode: "OFFLINE",
    location: "RAMS Meeting Room 1.02",
    meetingLink: null,
    day: 16,
    start: "09:00",
    end: "10:30",
  },
  {
    subject: "Offshore Mooring Reliability Check",
    description:
      "Check mooring-line reliability assumptions, inspection intervals, and the remaining-life estimates for the case vessel.",
    clientName: "RAMS Offshore Engineering Group",
    mode: "ONLINE",
    location: null,
    meetingLink: "https://zoom.us/j/99887766554",
    day: 22,
    start: "13:00",
    end: "14:30",
  },
  {
    subject: "Q4 Marine Systems Retrospective",
    description:
      "Close out the quarter with a retrospective on marine systems milestones, open risks, and the Q1 research plan.",
    clientName: "RAMS Marine Systems Programme",
    mode: "OFFLINE",
    location: "RAMS Auditorium 4.01",
    meetingLink: null,
    day: 28,
    start: "10:00",
    end: "11:30",
  },
];

function assertAllowedEnvironment() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to seed dummy meetings in production");
  }
}

function jakartaDate(day: number, time: string): Date {
  const [hour, minute] = time.split(":").map(Number);
  const iso = `${SEED_MONTH_DAY_PREFIX}-${String(day).padStart(2, "0")}T${String(
    hour,
  ).padStart(
    2,
    "0",
  )}:${String(minute).padStart(2, "0")}:00${SEED_TIMEZONE_OFFSET}`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid dummy meeting date: ${iso}`);
  }
  return date;
}

function formatSeedDate(date: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

async function loadSeedUsers(): Promise<SeedUser[]> {
  const [userDocs, dosenDocs] = await Promise.all([
    getUsersCollection()
      .find({
        role: { $in: [USER_ROLES.ADMIN, USER_ROLES.DOSEN] },
        isActive: true,
      })
      .toArray(),
    getDosenCollection()
      .find({}, { projection: { userId: 1 } })
      .toArray(),
  ]);

  const lecturerIds = new Set(
    dosenDocs.map((entry) => entry.userId.toString()),
  );

  const seedUsers: SeedUser[] = userDocs.map((user) => ({
    _id: user._id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    isLecturer: lecturerIds.has(user._id.toString()),
  }));

  // Existing lecturers become creators/PICs first, so a DOSEN account that is
  // used for manual testing always owns at least some of the fixtures.
  seedUsers.sort((a, b) => {
    if (a.isLecturer !== b.isLecturer) return a.isLecturer ? -1 : 1;
    if (a.role !== b.role) {
      return a.role === USER_ROLES.DOSEN ? -1 : 1;
    }
    return (a.displayName ?? a.email).localeCompare(b.displayName ?? b.email);
  });

  return seedUsers;
}

function pickUser(users: SeedUser[], offset: number): SeedUser {
  return users[((offset % users.length) + users.length) % users.length];
}

function uniqueUsers(users: SeedUser[]): SeedUser[] {
  const seen = new Set<string>();
  return users.filter((user) => {
    const id = user._id.toHexString();
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function buildMeetingDocument(
  definition: DummyMeetingDefinition,
  users: SeedUser[],
  index: number,
  now: Date,
): Omit<Meeting, "_id"> {
  const creator = pickUser(users, index);
  const primaryPic = pickUser(users, index + 1);
  const secondaryPic = pickUser(users, index + 2);
  const pics = uniqueUsers([primaryPic, secondaryPic]);
  const participants = uniqueUsers([
    creator,
    primaryPic,
    secondaryPic,
    pickUser(users, index + 4),
    pickUser(users, index + 6),
  ]);

  const startAt = jakartaDate(definition.day, definition.start);
  const endAt = jakartaDate(definition.day, definition.end);
  if (endAt.getTime() <= startAt.getTime()) {
    throw new Error(
      `Dummy meeting "${definition.subject}" ends before it starts`,
    );
  }

  // Run the fixture through the real API schema so the seed cannot drift from
  // the fields and validation the Meeting module expects.
  const parsed = createMeetingSchema.parse({
    title: `${DUMMY_TITLE_PREFIX}${definition.subject}`,
    description: definition.description,
    clientName: definition.clientName,
    mode: definition.mode,
    location: definition.mode === "OFFLINE" ? definition.location : null,
    startAt,
    endAt,
    primaryPicId: primaryPic._id.toHexString(),
    picIds: pics.map((user) => user._id.toHexString()),
    participantIds: participants.map((user) => user._id.toHexString()),
    meetingLink: definition.mode === "ONLINE" ? definition.meetingLink : null,
    additionalReminderEmails: [],
  });

  return {
    title: parsed.title,
    description: parsed.description,
    clientName: parsed.clientName,
    mode: parsed.mode,
    location: parsed.location ?? null,
    startAt: parsed.startAt,
    endAt: parsed.endAt,
    createdBy: creator._id,
    primaryPicId: new ObjectId(parsed.primaryPicId),
    picIds: parsed.picIds.map((id) => new ObjectId(id)),
    participantIds: parsed.participantIds.map((id) => new ObjectId(id)),
    meetingLink: parsed.meetingLink ?? null,
    additionalReminderEmails: parsed.additionalReminderEmails,
    createdAt: now,
    updatedAt: now,
  };
}

async function seedDummyMeetings() {
  const users = await loadSeedUsers();
  if (users.length === 0) {
    throw new Error(
      "No active ADMIN or DOSEN accounts found. Run `npm run seed:development` (or seed:admin / seed:dosen) before seeding dummy meetings.",
    );
  }

  const now = new Date();
  const documents = DUMMY_MEETINGS.map((definition, index) =>
    buildMeetingDocument(definition, users, index, now),
  );

  // `title` is the natural key for these fixtures. replaceOne keeps the
  // document shape exact and upserting by title means repeated runs update the
  // same ten records instead of creating duplicates.
  const result = await getMeetingsCollection().bulkWrite(
    documents.map((replacement) => ({
      replaceOne: {
        filter: { title: replacement.title },
        replacement,
        upsert: true,
      },
    })),
  );

  console.log(
    `✅ Seeded ${documents.length} dummy meetings for December ${SEED_YEAR} (${result.upsertedCount} new, ${result.modifiedCount} updated, ${result.matchedCount} matched)`,
  );
  console.log(
    `   Writers: lecturers first, then admins (${users.filter((user) => user.isLecturer).length} lecturer account(s) available)`,
  );
  for (const document of documents) {
    console.log(
      `   • ${formatSeedDate(document.startAt)} — ${document.title} (${document.mode})`,
    );
  }
}

async function cleanDummyMeetings() {
  const meetings = getMeetingsCollection();
  const dummies = await meetings
    .find({ title: DUMMY_TITLE_PATTERN }, { projection: { _id: 1 } })
    .toArray();
  const dummyIds = dummies.map((meeting) => meeting._id);

  let deletedReminders = 0;
  if (dummyIds.length > 0) {
    const reminders = getDatabase().collection<MeetingReminderDelivery>(
      MEETING_REMINDER_COLLECTION,
    );
    const reminderResult = await reminders.deleteMany({
      meetingId: { $in: dummyIds },
    });
    deletedReminders = reminderResult.deletedCount;
  }

  const meetingResult =
    dummyIds.length > 0
      ? await meetings.deleteMany({ _id: { $in: dummyIds } })
      : { deletedCount: 0 };

  console.log(
    `🧹 Removed ${meetingResult.deletedCount} "${DUMMY_TITLE_PREFIX}" meeting(s) and ${deletedReminders} reminder delivery record(s)`,
  );
}

async function main() {
  assertAllowedEnvironment();
  await connectDatabase();

  if (process.argv.includes("--clean")) {
    await cleanDummyMeetings();
    return;
  }

  await seedDummyMeetings();
}

if (basename(process.argv[1] ?? "") === "seed-dummy-meetings.ts") {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error("❌ Failed to seed dummy meetings:", error);
      process.exit(1);
    });
}
