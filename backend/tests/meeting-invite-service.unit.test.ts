import { ObjectId } from "mongodb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const flags = vi.hoisted(() => ({ invitesEnabled: true }));

vi.mock("../src/config/meeting-invites.js", () => ({
  isMeetingCalendarInvitesEnabled: () => flags.invitesEnabled,
  meetingUsesCalendarInvites: (meeting: { recurrenceGroupId?: string | null }) =>
    flags.invitesEnabled && !meeting.recurrenceGroupId,
}));

const mailjet = vi.hoisted(() => ({
  isMailjetConfigured: vi.fn(() => true),
  sendEmail: vi.fn(),
}));
vi.mock("../src/lib/mailjet.js", () => mailjet);

const repository = vi.hoisted(() => ({
  applyInvitePlan: vi.fn(async () => true),
  claimInvite: vi.fn(),
  completeInviteClaim: vi.fn(async () => "final"),
  failInviteClaim: vi.fn(async () => "final"),
  findDueInvites: vi.fn(async () => []),
  findInvitesForMeeting: vi.fn(async () => []),
  requeueExpiredInviteLeases: vi.fn(async () => ({ requeued: 0, unknown: 0 })),
  retryInviteClaim: vi.fn(async () => true),
}));
vi.mock(
  "../src/modules/meeting-invites/meeting-invite.repository.js",
  () => repository,
);

const recipients = vi.hoisted(() => ({
  resolveMeetingReminderRecipients: vi.fn(),
  resolveMeetingOrganizerContact: vi.fn(),
}));
vi.mock(
  "../src/modules/meeting-reminders/meeting-reminder.recipients.js",
  () => recipients,
);

import {
  dispatchMeetingInvites,
  syncMeetingCalendarInvites,
} from "../src/modules/meeting-invites/meeting-invite.service.js";
import {
  buildInviteSnapshot,
  inviteFingerprint,
  type InvitePlanAction,
} from "../src/modules/meeting-invites/meeting-invite.planner.js";
import type { MeetingCalendarInvite } from "../src/modules/meeting-invites/meeting-invite.types.js";
import type { Meeting } from "../src/modules/meetings/meeting.types.js";

const NOW = new Date("2031-03-01T00:00:00.000Z");
const MEETING_ID = new ObjectId("0000000000000000000000c1");
const CREATOR_ID = new ObjectId("0000000000000000000000c2");
const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };
const config = {
  intervals: [1440, 60],
  cronSchedule: "* * * * *",
  pollMs: 60_000,
  timezone: "Asia/Jakarta",
  maxAttempts: 4,
  leaseMs: 120_000,
  retryBaseMs: 60_000,
  retryCapMs: 900_000,
};

function meeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    _id: MEETING_ID,
    title: "LNG terminal safety briefing",
    description: "Review the emergency response flow.",
    mode: "ONLINE",
    location: null,
    meetingLink: "https://meet.example.com/lng",
    startAt: new Date("2031-03-04T07:00:00.000Z"),
    endAt: new Date("2031-03-04T08:30:00.000Z"),
    createdBy: CREATOR_ID,
    participantIds: [],
    calendarSequence: 0,
    recurrenceGroupId: null,
    ...overrides,
  } as Meeting;
}

function invite(
  overrides: Partial<MeetingCalendarInvite> = {},
): MeetingCalendarInvite {
  const snapshot = buildInviteSnapshot(
    meeting(),
    { email: "creator@its.ac.id", name: "Creator" },
    [
      { email: "creator@its.ac.id", name: "Creator" },
      { email: "guest@gmail.com", name: "guest@gmail.com" },
    ],
  );
  return {
    _id: new ObjectId("0000000000000000000000d1"),
    meetingId: MEETING_ID,
    recipientEmail: "guest@gmail.com",
    recipientName: "guest@gmail.com",
    desiredState: "invited",
    desiredSequence: 0,
    cancelKind: null,
    fingerprint: inviteFingerprint(snapshot),
    snapshot,
    revision: 1,
    version: 2,
    sentState: null,
    sentSequence: null,
    sentFingerprint: null,
    status: "sending",
    attempts: 1,
    nextAttemptAt: null,
    leaseOwner: "test-instance",
    leaseExpiresAt: null,
    lastAttemptAt: NOW,
    sentAt: null,
    provider: null,
    providerMessageId: null,
    lastFailureReason: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function appliedActions(): InvitePlanAction[] {
  return repository.applyInvitePlan.mock.calls.map(
    (call) => (call as unknown as [InvitePlanAction])[0],
  );
}

function sentIcs(): string {
  const message = mailjet.sendEmail.mock.calls[0]![0];
  return Buffer.from(message.attachments[0].base64Content, "base64").toString(
    "utf8",
  );
}

async function dispatchOne(claimed: MeetingCalendarInvite) {
  repository.findDueInvites.mockResolvedValueOnce([claimed]);
  repository.claimInvite.mockResolvedValueOnce(claimed);
  return dispatchMeetingInvites({
    now: NOW,
    config,
    instanceId: "test-instance",
    logger: silentLogger,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  flags.invitesEnabled = true;
  mailjet.isMailjetConfigured.mockReturnValue(true);
  mailjet.sendEmail.mockResolvedValue({
    sent: true,
    status: "accepted",
    provider: "mailjet",
    providerMessageId: "msg-1",
  });
  repository.findInvitesForMeeting.mockResolvedValue([]);
  repository.applyInvitePlan.mockResolvedValue(true);
  recipients.resolveMeetingOrganizerContact.mockResolvedValue({
    name: "Creator",
    email: "creator@its.ac.id",
  });
  recipients.resolveMeetingReminderRecipients.mockResolvedValue([
    {
      userId: CREATOR_ID.toString(),
      email: "Creator@its.ac.id",
      displayName: "Creator",
      role: "DOSEN",
    },
    {
      userId: "email:guest@gmail.com",
      email: "guest@gmail.com",
      displayName: "guest@gmail.com",
      role: "DOSEN",
    },
  ]);
});

describe("syncMeetingCalendarInvites", () => {
  it("invites the creator and every invited participant, by lowercase email", async () => {
    await syncMeetingCalendarInvites(meeting(), { now: NOW });

    const actions = appliedActions();
    expect(actions).toHaveLength(2);
    expect(actions.every((action) => action.kind === "insert")).toBe(true);
    const emails = actions.map((action) =>
      action.kind === "insert" ? action.row.recipientEmail : null,
    );
    expect(emails.sort()).toEqual(["creator@its.ac.id", "guest@gmail.com"]);
  });

  it("cancels the event for a participant who was removed", async () => {
    repository.findInvitesForMeeting.mockResolvedValue([
      invite({
        recipientEmail: "removed@gmail.com",
        status: "synced",
        sentState: "invited",
        sentSequence: 0,
      }),
    ]);

    await syncMeetingCalendarInvites(meeting(), { now: NOW });

    const update = appliedActions().find((action) => action.kind === "update");
    expect(update?.kind).toBe("update");
    if (update?.kind !== "update") return;
    expect(update.set).toMatchObject({
      desiredState: "cancelled",
      cancelKind: "recipient_removed",
      status: "pending",
    });
  });

  it("cancels every recipient when the meeting is deleted", async () => {
    repository.findInvitesForMeeting.mockResolvedValue([
      invite({ status: "synced", sentState: "invited", sentSequence: 0 }),
    ]);

    await syncMeetingCalendarInvites(meeting(), { now: NOW, deleted: true });

    expect(recipients.resolveMeetingReminderRecipients).not.toHaveBeenCalled();
    const [action] = appliedActions();
    if (action?.kind !== "update") throw new Error("expected update");
    expect(action.set).toMatchObject({
      desiredState: "cancelled",
      cancelKind: "meeting_cancelled",
    });
  });

  it("re-plans when a row changed between read and write", async () => {
    repository.applyInvitePlan
      .mockResolvedValueOnce(false)
      .mockResolvedValue(true);

    await syncMeetingCalendarInvites(meeting(), { now: NOW });

    expect(repository.findInvitesForMeeting).toHaveBeenCalledTimes(2);
  });

  it("does nothing while invites are disabled", async () => {
    flags.invitesEnabled = false;
    await syncMeetingCalendarInvites(meeting(), { now: NOW });
    expect(repository.findInvitesForMeeting).not.toHaveBeenCalled();
  });

  it("leaves recurring series and finished meetings alone", async () => {
    await syncMeetingCalendarInvites(
      meeting({ recurrenceGroupId: "series-1" }),
      { now: NOW },
    );
    await syncMeetingCalendarInvites(meeting(), {
      now: new Date("2031-03-05T00:00:00.000Z"),
    });
    expect(repository.findInvitesForMeeting).not.toHaveBeenCalled();
  });
});

describe("dispatchMeetingInvites", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("emails a REQUEST invite and records what was delivered", async () => {
    vi.stubEnv("MAILJET_SENDER_EMAIL", "no-reply@rams.test");
    const summary = await dispatchOne(invite());

    expect(summary.sent).toBe(1);
    const message = mailjet.sendEmail.mock.calls[0]![0];
    expect(message.to).toBe("guest@gmail.com");
    expect(message.subject).toMatch(/^Invitation: LNG terminal safety briefing/);
    expect(message.attachments[0].contentType).toBe(
      "text/calendar; charset=utf-8; method=REQUEST",
    );

    const ics = sentIcs();
    expect(ics).toContain("METHOD:REQUEST\r\n");
    expect(ics).toContain(`UID:meeting-${MEETING_ID.toString()}@rams.co.id\r\n`);
    expect(ics).toContain("SEQUENCE:0\r\n");
    // The sender mailbox organizes; the creator is an ordinary attendee, so
    // Gmail does not treat the creator's copy as an event they already own.
    expect(ics).toContain(
      "ORGANIZER;CN=\"Creator via RAMS\":mailto:no-reply@rams.test",
    );
    expect(ics).toMatch(/ATTENDEE;[^\r\n]*:mailto:creator@its\.ac\.id/);
    expect(ics).toContain("mailto:guest@gmail.com");

    expect(repository.completeInviteClaim).toHaveBeenCalledWith(
      expect.objectContaining({
        finalStatus: "synced",
        delivered: expect.objectContaining({
          state: "invited",
          sequence: 0,
          provider: "mailjet",
          providerMessageId: "msg-1",
        }),
      }),
    );
  });

  it("labels a second REQUEST as an updated invitation", async () => {
    await dispatchOne(
      invite({ sentState: "invited", sentSequence: 0, desiredSequence: 1 }),
    );

    expect(mailjet.sendEmail.mock.calls[0]![0].subject).toMatch(
      /^Updated invitation:/,
    );
    expect(sentIcs()).toContain("SEQUENCE:1\r\n");
  });

  it("sends a CANCEL that names only the removed recipient", async () => {
    await dispatchOne(
      invite({
        desiredState: "cancelled",
        cancelKind: "recipient_removed",
        desiredSequence: 1,
        sentState: "invited",
        sentSequence: 0,
      }),
    );

    const message = mailjet.sendEmail.mock.calls[0]![0];
    expect(message.subject).toMatch(/^Removed:/);
    const ics = sentIcs();
    expect(ics).toContain("METHOD:CANCEL\r\n");
    expect(ics).toContain("SEQUENCE:1\r\n");
    const attendeeLines = ics
      .split("\r\n")
      .filter((line) => line.startsWith("ATTENDEE"));
    expect(attendeeLines).toHaveLength(1);
    expect(attendeeLines[0]).toContain("mailto:guest@gmail.com");
  });

  it("skips an invite whose meeting has already ended", async () => {
    const ended = invite();
    ended.snapshot.endAt = new Date("2031-02-28T00:00:00.000Z");

    const summary = await dispatchOne(ended);

    expect(mailjet.sendEmail).not.toHaveBeenCalled();
    expect(summary.skipped).toBe(1);
    expect(repository.completeInviteClaim).toHaveBeenCalledWith(
      expect.objectContaining({ finalStatus: "skipped" }),
    );
  });

  it("retries a transient provider failure with backoff", async () => {
    mailjet.sendEmail.mockResolvedValue({
      sent: false,
      status: "failed",
      provider: "mailjet",
      reason: "timeout",
    });

    const summary = await dispatchOne(invite({ attempts: 1 }));

    expect(summary.retried).toBe(1);
    expect(repository.retryInviteClaim).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: "timeout",
        nextAttemptAt: new Date(NOW.getTime() + 60_000),
      }),
    );
  });

  it("marks a rejected recipient as failed without retrying", async () => {
    mailjet.sendEmail.mockResolvedValue({
      sent: false,
      status: "failed",
      provider: "mailjet",
      reason: "envelope_rejected",
    });

    const summary = await dispatchOne(invite());

    expect(repository.retryInviteClaim).not.toHaveBeenCalled();
    expect(repository.failInviteClaim).toHaveBeenCalledWith(
      expect.objectContaining({ status: "failed", reason: "envelope_rejected" }),
    );
    expect(summary.failed).toBe(1);
  });

  it("gives up as unknown once the attempts run out", async () => {
    mailjet.sendEmail.mockResolvedValue({
      sent: false,
      status: "failed",
      provider: "mailjet",
      reason: "timeout",
    });

    const summary = await dispatchOne(invite({ attempts: 4 }));

    expect(repository.failInviteClaim).toHaveBeenCalledWith(
      expect.objectContaining({ status: "unknown" }),
    );
    expect(summary.unknown).toBe(1);
  });

  it("sends nothing while invites are disabled or Mailjet is not configured", async () => {
    flags.invitesEnabled = false;
    await dispatchMeetingInvites({ now: NOW, config, logger: silentLogger });
    flags.invitesEnabled = true;
    mailjet.isMailjetConfigured.mockReturnValue(false);
    await dispatchMeetingInvites({ now: NOW, config, logger: silentLogger });

    expect(repository.findDueInvites).not.toHaveBeenCalled();
    expect(mailjet.sendEmail).not.toHaveBeenCalled();
  });
});
