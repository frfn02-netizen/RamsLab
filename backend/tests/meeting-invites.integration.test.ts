import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// Turn the feature on and point Mailjet at a fake transport before the env
// module is parsed. No request leaves the process.
vi.hoisted(() => {
  process.env.MEETING_CALENDAR_INVITES_ENABLED = "true";
  process.env.MAILJET_API_KEY = "vitest-key";
  process.env.MAILJET_SECRET_KEY = "vitest-secret";
  process.env.MAILJET_SENDER_EMAIL = "no-reply@rams.test";
  process.env.MAILJET_SENDER_NAME = "RAMS Vitest";
});

import request from "supertest";
import { ObjectId } from "mongodb";

import app from "../src/app.js";
import { connectDatabase } from "../src/config/database.js";
import { setMailjetTransportForTesting } from "../src/lib/mailjet.js";
import { getMeetingsCollection } from "../src/modules/meetings/meeting.repository.js";
import { getUsersCollection } from "../src/modules/users/user.repository.js";
import {
  createMeetingInviteIndexes,
  getMeetingInvitesCollection,
} from "../src/modules/meeting-invites/meeting-invite.index.js";
import { runMeetingInviteCycle } from "../src/modules/meeting-invites/meeting-invite.service.js";
import {
  ensureTestUsers,
  restoreUserFixtures,
  signTestToken,
  snapshotUserFixtures,
  TEST_ADMIN_USER_ID,
  TEST_DOSEN_USER_ID,
} from "./auth-fixture.js";

const OTHER_DOSEN_ID = "00000000000000000000f101";
const OTHER_DOSEN_EMAIL = "vitest.invite.other@test.local";
const CREATOR_EMAIL = "vitest.dosen.account@test.local";
const GUEST_EMAIL = "vitest.invite.guest@gmail.test";
const TITLE_PREFIX = "Vitest Calendar Invites";
const DAY_MS = 24 * 60 * 60_000;

interface SentEmail {
  to: string;
  subject: string;
  ics: string;
}

const sent: SentEmail[] = [];
let failNextSends = 0;
let token: string;
let databaseReady = false;
let fixtureSnapshots: Awaited<ReturnType<typeof snapshotUserFixtures>> = [];

async function fakeMailjet(_url: unknown, init?: RequestInit) {
  const body = JSON.parse(String(init?.body));
  const message = body.Messages[0];
  if (failNextSends > 0) {
    failNextSends -= 1;
    return new Response(JSON.stringify({ ErrorMessage: "Unavailable" }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }
  sent.push({
    to: message.To[0].Email,
    subject: message.Subject,
    ics: Buffer.from(message.Attachments[0].Base64Content, "base64").toString(
      "utf8",
    ),
  });
  return new Response(
    JSON.stringify({
      Messages: [
        {
          Status: "success",
          To: [{ Email: message.To[0].Email, MessageID: `msg-${sent.length}` }],
        },
      ],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

function takeSent(): SentEmail[] {
  return sent.splice(0, sent.length).sort((a, b) => a.to.localeCompare(b.to));
}

function icsField(ics: string, name: string): string | undefined {
  return ics
    .split("\r\n")
    .find((line) => line.startsWith(`${name}:`))
    ?.slice(name.length + 1);
}

async function inviteRows(meetingId: string) {
  return getMeetingInvitesCollection()
    .find({ meetingId: new ObjectId(meetingId) })
    .sort({ recipientEmail: 1 })
    .toArray();
}

/** Waits for the background dispatch that follows every meeting change. */
async function waitForInvites(meetingId: string) {
  await vi.waitFor(
    async () => {
      const rows = await inviteRows(meetingId);
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        expect(["synced", "skipped"]).toContain(row.status);
      }
    },
    { timeout: 5_000, interval: 50 },
  );
}

async function createMeeting(overrides: Record<string, unknown> = {}) {
  const startAt = new Date(Date.now() + 3 * DAY_MS);
  const response = await request(app)
    .post("/api/meetings")
    .set("Cookie", `rams_access_token=${token}`)
    .send({
      title: `${TITLE_PREFIX} ${new ObjectId().toString()}`,
      description: "Brief the team on the terminal safety review.",
      clientName: "RAMS Test Client",
      mode: "ONLINE",
      meetingLink: "https://meet.example.com/invite-test",
      primaryPicId: TEST_DOSEN_USER_ID,
      picIds: [TEST_DOSEN_USER_ID],
      participantIds: [OTHER_DOSEN_ID],
      manualInternalParticipants: [GUEST_EMAIL],
      startAt: startAt.toISOString(),
      endAt: new Date(startAt.getTime() + 90 * 60_000).toISOString(),
      ...overrides,
    });
  expect(response.status).toBe(201);
  return response.body.data.meeting._id as string;
}

function patchMeeting(id: string, body: Record<string, unknown>) {
  return request(app)
    .patch(`/api/meetings/${id}`)
    .set("Cookie", `rams_access_token=${token}`)
    .send(body);
}

beforeAll(async () => {
  await connectDatabase();
  databaseReady = true;
  fixtureSnapshots = await snapshotUserFixtures([
    TEST_ADMIN_USER_ID,
    TEST_DOSEN_USER_ID,
    OTHER_DOSEN_ID,
  ]);
  await ensureTestUsers();
  const now = new Date();
  await getUsersCollection().updateOne(
    { _id: new ObjectId(OTHER_DOSEN_ID) },
    {
      $set: {
        email: OTHER_DOSEN_EMAIL,
        displayName: "Other Dosen",
        role: "DOSEN",
        isActive: true,
        tokenVersion: 0,
        updatedAt: now,
      },
      $setOnInsert: {
        passwordHash: "not-used-by-tests",
        lastLoginAt: null,
        createdAt: now,
      },
    },
    { upsert: true },
  );
  await createMeetingInviteIndexes();
  setMailjetTransportForTesting(fakeMailjet as typeof fetch);
  token = signTestToken(TEST_DOSEN_USER_ID, "DOSEN");
});

afterEach(() => {
  sent.length = 0;
  failNextSends = 0;
});

afterAll(async () => {
  setMailjetTransportForTesting(null);
  if (!databaseReady) return;
  const meetings = await getMeetingsCollection()
    .find({ title: { $regex: `^${TITLE_PREFIX}` } }, { projection: { _id: 1 } })
    .toArray();
  const ids = meetings.map((meeting) => meeting._id);
  await getMeetingInvitesCollection().deleteMany({ meetingId: { $in: ids } });
  await getMeetingsCollection().deleteMany({ _id: { $in: ids } });
  await restoreUserFixtures(fixtureSnapshots);
});

describe("meeting calendar invites, end to end", () => {
  it("follows a meeting from creation to cancellation", async () => {
    // 1. Creating the meeting invites the creator, the registered participant,
    //    and the email added by hand.
    const id = await createMeeting();
    await waitForInvites(id);
    let emails = takeSent();
    expect(emails.map((email) => email.to)).toEqual([
      OTHER_DOSEN_EMAIL,
      CREATOR_EMAIL,
      GUEST_EMAIL,
    ].sort());
    for (const email of emails) {
      expect(email.subject).toMatch(/^Invitation: Vitest Calendar Invites/);
      expect(icsField(email.ics, "METHOD")).toBe("REQUEST");
      expect(icsField(email.ics, "UID")).toBe(`meeting-${id}@rams.co.id`);
      expect(icsField(email.ics, "SEQUENCE")).toBe("0");
      expect(email.ics).toContain("mailto:no-reply@rams.test");
      expect(email.ics).toMatch(
        new RegExp(`ATTENDEE;[^\\r\\n]*:mailto:${CREATOR_EMAIL.replace(/\./g, "\\.")}`),
      );
    }

    // 2. Moving the meeting updates every calendar with a higher SEQUENCE.
    const movedStart = new Date(Date.now() + 4 * DAY_MS);
    const moved = await patchMeeting(id, {
      startAt: movedStart.toISOString(),
      endAt: new Date(movedStart.getTime() + 60 * 60_000).toISOString(),
    });
    expect(moved.status).toBe(200);
    await waitForInvites(id);
    emails = takeSent();
    expect(emails).toHaveLength(3);
    for (const email of emails) {
      expect(email.subject).toMatch(/^Updated invitation:/);
      expect(icsField(email.ics, "METHOD")).toBe("REQUEST");
      expect(icsField(email.ics, "SEQUENCE")).toBe("1");
    }

    // 3. A change calendars do not show sends nothing.
    const clientOnly = await patchMeeting(id, { clientName: "Another Client" });
    expect(clientOnly.status).toBe(200);
    await waitForInvites(id);
    expect(takeSent()).toEqual([]);

    // 4. Removing a participant cancels only that person's event.
    const removed = await patchMeeting(id, { participantIds: [] });
    expect(removed.status).toBe(200);
    await waitForInvites(id);
    emails = takeSent();
    expect(emails).toHaveLength(1);
    expect(emails[0]!.to).toBe(OTHER_DOSEN_EMAIL);
    expect(emails[0]!.subject).toMatch(/^Removed:/);
    expect(icsField(emails[0]!.ics, "METHOD")).toBe("CANCEL");
    expect(icsField(emails[0]!.ics, "SEQUENCE")).toBe("2");

    // 5. Adding them back invites them again with a newer SEQUENCE.
    const readded = await patchMeeting(id, { participantIds: [OTHER_DOSEN_ID] });
    expect(readded.status).toBe(200);
    await waitForInvites(id);
    emails = takeSent();
    expect(emails).toHaveLength(1);
    expect(emails[0]!.to).toBe(OTHER_DOSEN_EMAIL);
    expect(emails[0]!.subject).toMatch(/^Invitation:/);
    expect(icsField(emails[0]!.ics, "METHOD")).toBe("REQUEST");
    expect(icsField(emails[0]!.ics, "SEQUENCE")).toBe("3");

    // 6. Cancelling the meeting removes it from every calendar.
    const cancelled = await request(app)
      .post(`/api/meetings/${id}/cancel`)
      .set("Cookie", `rams_access_token=${token}`)
      .send({ reason: "Postponed" });
    expect(cancelled.status).toBe(200);
    await waitForInvites(id);
    emails = takeSent();
    expect(emails).toHaveLength(3);
    for (const email of emails) {
      expect(email.subject).toMatch(/^Cancelled:/);
      expect(icsField(email.ics, "METHOD")).toBe("CANCEL");
    }

    const rows = await inviteRows(id);
    expect(rows.map((row) => [row.desiredState, row.sentState, row.status])).toEqual([
      ["cancelled", "cancelled", "synced"],
      ["cancelled", "cancelled", "synced"],
      ["cancelled", "cancelled", "synced"],
    ]);
  });

  it("cancels every calendar event when the meeting is deleted", async () => {
    const id = await createMeeting();
    await waitForInvites(id);
    takeSent();

    const deleted = await request(app)
      .delete(`/api/meetings/${id}`)
      .set("Cookie", `rams_access_token=${token}`);
    expect(deleted.status).toBe(200);
    await waitForInvites(id);

    const emails = takeSent();
    expect(emails).toHaveLength(3);
    for (const email of emails) {
      expect(email.subject).toMatch(/^Cancelled:/);
      expect(icsField(email.ics, "METHOD")).toBe("CANCEL");
      expect(icsField(email.ics, "UID")).toBe(`meeting-${id}@rams.co.id`);
    }
  });

  it("does not invite anyone to a recurring series yet", async () => {
    const start = new Date(Date.now() + 3 * DAY_MS);
    const until = new Date(start.getTime() + 14 * DAY_MS)
      .toISOString()
      .slice(0, 10);
    const id = await createMeeting({
      participantIds: [],
      manualInternalParticipants: [],
      recurrence: { frequency: "WEEKLY", until },
    });

    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await inviteRows(id)).toEqual([]);
    expect(takeSent()).toEqual([]);
  });

  it("retries a failed send on the next scheduled cycle", async () => {
    failNextSends = 3;
    const id = await createMeeting();

    await vi.waitFor(
      async () => {
        const rows = await inviteRows(id);
        expect(rows).toHaveLength(3);
        for (const row of rows) {
          expect(row.status).toBe("pending");
          expect(row.nextAttemptAt).not.toBeNull();
        }
      },
      { timeout: 5_000, interval: 50 },
    );
    expect(takeSent()).toEqual([]);

    const summary = await runMeetingInviteCycle({
      now: new Date(Date.now() + 2 * 60_000),
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });
    expect(summary.sent).toBe(3);
    expect(takeSent()).toHaveLength(3);
    for (const row of await inviteRows(id)) {
      expect(row.status).toBe("synced");
      expect(row.attempts).toBe(2);
    }
  });
});
