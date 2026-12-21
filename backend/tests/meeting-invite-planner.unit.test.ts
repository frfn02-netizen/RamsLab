import { ObjectId } from "mongodb";
import { describe, expect, it } from "vitest";

import {
  buildInviteSnapshot,
  inviteFingerprint,
  nextInviteSequence,
  planInviteRow,
} from "../src/modules/meeting-invites/meeting-invite.planner.js";
import type {
  MeetingCalendarInvite,
  MeetingInviteSnapshot,
} from "../src/modules/meeting-invites/meeting-invite.types.js";

const NOW = new Date("2031-03-01T00:00:00.000Z");
const MEETING_ID = new ObjectId("0000000000000000000000a1");
const RECIPIENT = { email: "dosen@its.ac.id", name: "Dosen" };

function snapshot(
  overrides: Partial<MeetingInviteSnapshot> = {},
): MeetingInviteSnapshot {
  return buildInviteSnapshot(
    {
      title: "Safety briefing",
      description: "Agenda",
      mode: "ONLINE",
      location: null,
      meetingLink: "https://meet.example.com/a",
      startAt: new Date("2031-03-04T02:00:00.000Z"),
      endAt: new Date("2031-03-04T03:00:00.000Z"),
      ...overrides,
    },
    { email: "creator@its.ac.id", name: "Creator" },
    [RECIPIENT],
  );
}

function row(overrides: Partial<MeetingCalendarInvite> = {}): MeetingCalendarInvite {
  const base = snapshot();
  return {
    _id: new ObjectId("0000000000000000000000b1"),
    meetingId: MEETING_ID,
    recipientEmail: RECIPIENT.email,
    recipientName: RECIPIENT.name,
    desiredState: "invited",
    desiredSequence: 0,
    cancelKind: null,
    fingerprint: inviteFingerprint(base),
    snapshot: base,
    revision: 1,
    version: 3,
    sentState: "invited",
    sentSequence: 0,
    sentFingerprint: inviteFingerprint(base),
    status: "synced",
    attempts: 1,
    nextAttemptAt: null,
    leaseOwner: null,
    leaseExpiresAt: null,
    lastAttemptAt: NOW,
    sentAt: NOW,
    provider: "mailjet",
    providerMessageId: "m-1",
    lastFailureReason: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function plan(
  existing: MeetingCalendarInvite | null,
  desiredState: "invited" | "cancelled",
  options: { snapshot?: MeetingInviteSnapshot; meetingSequence?: number } = {},
) {
  return planInviteRow({
    existing,
    meetingId: MEETING_ID,
    recipient: RECIPIENT,
    desiredState,
    cancelKind: "recipient_removed",
    snapshot: options.snapshot ?? snapshot(),
    meetingSequence: options.meetingSequence ?? 0,
    now: NOW,
  });
}

describe("meeting invite fingerprint", () => {
  it("ignores the attendee list so a new participant does not resend to everyone", () => {
    const base = snapshot();
    expect(inviteFingerprint({ ...base, attendees: [] })).toBe(
      inviteFingerprint(base),
    );
  });

  it("changes when a visible detail changes", () => {
    expect(inviteFingerprint(snapshot({ title: "Renamed" }))).not.toBe(
      inviteFingerprint(snapshot()),
    );
    expect(
      inviteFingerprint(
        snapshot({ startAt: new Date("2031-03-04T04:00:00.000Z") }),
      ),
    ).not.toBe(inviteFingerprint(snapshot()));
  });
});

describe("nextInviteSequence", () => {
  it("starts at the meeting sequence for a new recipient", () => {
    expect(nextInviteSequence(null, 0)).toBe(0);
    expect(nextInviteSequence(null, 3)).toBe(3);
  });

  it("always grows past the recipient's previous sequence", () => {
    expect(nextInviteSequence({ desiredSequence: 4 }, 1)).toBe(5);
    expect(nextInviteSequence({ desiredSequence: 1 }, 6)).toBe(6);
  });
});

describe("planInviteRow", () => {
  it("inserts a pending invite for a new recipient", () => {
    const action = plan(null, "invited", { meetingSequence: 2 });
    expect(action?.kind).toBe("insert");
    if (action?.kind !== "insert") return;
    expect(action.row).toMatchObject({
      meetingId: MEETING_ID,
      recipientEmail: RECIPIENT.email,
      desiredState: "invited",
      desiredSequence: 2,
      status: "pending",
      sentState: null,
      attempts: 0,
    });
  });

  it("does nothing when the recipient already has the same details", () => {
    expect(plan(row(), "invited")).toBeNull();
  });

  it("does nothing for a recipient who was never invited and is not wanted", () => {
    expect(plan(null, "cancelled")).toBeNull();
    expect(plan(row({ desiredState: "cancelled" }), "cancelled")).toBeNull();
  });

  it("queues an update with a higher sequence when details change", () => {
    const action = plan(row(), "invited", {
      snapshot: snapshot({ title: "Moved briefing" }),
    });
    expect(action?.kind).toBe("update");
    if (action?.kind !== "update") return;
    expect(action.expectedVersion).toBe(3);
    expect(action.set).toMatchObject({
      desiredState: "invited",
      desiredSequence: 1,
      revision: 2,
      status: "pending",
      attempts: 0,
      cancelKind: null,
    });
  });

  it("leaves an in-flight send alone and only changes what it wants next", () => {
    const action = plan(row({ status: "sending", attempts: 1 }), "invited", {
      snapshot: snapshot({ title: "Moved briefing" }),
    });
    if (action?.kind !== "update") throw new Error("expected update");
    expect(action.set.status).toBe("sending");
    expect(action.set).not.toHaveProperty("attempts");
    expect(action.set.revision).toBe(2);
  });

  it("queues a cancellation when a delivered recipient is removed", () => {
    const action = plan(row(), "cancelled");
    if (action?.kind !== "update") throw new Error("expected update");
    expect(action.set).toMatchObject({
      desiredState: "cancelled",
      desiredSequence: 1,
      status: "pending",
      cancelKind: "recipient_removed",
    });
  });

  it("skips the cancellation when no invite ever reached the recipient", () => {
    const action = plan(
      row({ sentState: null, sentSequence: null, status: "failed" }),
      "cancelled",
    );
    if (action?.kind !== "update") throw new Error("expected update");
    expect(action.set.status).toBe("skipped");
  });

  it("still cancels when an earlier send ended without a clear answer", () => {
    const action = plan(
      row({ sentState: null, sentSequence: null, status: "unknown" }),
      "cancelled",
    );
    if (action?.kind !== "update") throw new Error("expected update");
    expect(action.set.status).toBe("pending");
  });

  it("re-invites a removed recipient with a newer sequence than the cancellation", () => {
    const action = plan(
      row({
        desiredState: "cancelled",
        desiredSequence: 1,
        sentState: "cancelled",
        sentSequence: 1,
      }),
      "invited",
    );
    if (action?.kind !== "update") throw new Error("expected update");
    expect(action.set).toMatchObject({
      desiredState: "invited",
      desiredSequence: 2,
      status: "pending",
    });
  });
});
