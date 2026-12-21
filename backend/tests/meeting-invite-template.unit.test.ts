import { describe, expect, it } from "vitest";

import { buildInviteSnapshot } from "../src/modules/meeting-invites/meeting-invite.planner.js";
import {
  renderMeetingInviteEmail,
  type MeetingInviteEmailInput,
} from "../src/modules/meeting-invites/meeting-invite.template.js";

const snapshot = buildInviteSnapshot(
  {
    title: "Budget <review>",
    description: "Line one\nLine two",
    mode: "HYBRID",
    location: "Room 101",
    meetingLink: "https://meet.example.com/budget",
    startAt: new Date("2031-03-04T02:00:00.000Z"),
    endAt: new Date("2031-03-04T03:30:00.000Z"),
  },
  { email: "creator@its.ac.id", name: "Dr. Creator" },
  [],
);

function render(overrides: Partial<MeetingInviteEmailInput> = {}) {
  return renderMeetingInviteEmail({
    kind: "new",
    meetingId: "0000000000000000000000e1",
    snapshot,
    recipientName: "Guest",
    timezone: "Asia/Jakarta",
    ...overrides,
  });
}

describe("renderMeetingInviteEmail", () => {
  it("shows the meeting time in the configured timezone", () => {
    const email = render();
    expect(email.subject).toBe(
      "Invitation: Budget <review> - Tuesday, 04 March 2031, 09:00-10:30",
    );
    expect(email.text).toContain("When: Tuesday, 04 March 2031, 09:00-10:30 (Asia/Jakarta)");
    expect(email.text).toContain("Location: Room 101");
    expect(email.text).toContain("Organizer: Dr. Creator");
    expect(email.text).toContain("Agenda:\nLine one\nLine two");
  });

  it("uses a distinct subject for updates, cancellations, and removals", () => {
    expect(render({ kind: "updated" }).subject).toMatch(/^Updated invitation:/);
    expect(
      render({ kind: "cancelled", cancelKind: "meeting_cancelled" }).subject,
    ).toMatch(/^Cancelled:/);
    expect(
      render({ kind: "cancelled", cancelKind: "recipient_removed" }).subject,
    ).toMatch(/^Removed:/);
  });

  it("leaves the join link, agenda, and RAMS link out of a cancellation", () => {
    const email = render({ kind: "cancelled", cancelKind: "meeting_cancelled" });
    expect(email.text).not.toContain("meet.example.com");
    expect(email.text).not.toContain("Agenda:");
    expect(email.text).not.toContain("View the meeting in RAMS");
    expect(email.text).toContain('The RAMS meeting "Budget <review>" has been cancelled.');
  });

  it("escapes meeting text in the HTML body", () => {
    const { html } = render();
    expect(html).toContain("Budget &lt;review&gt;");
    expect(html).not.toContain("Budget <review>");
  });

  it("contains no em dash in any variant", () => {
    for (const kind of ["new", "updated", "cancelled"] as const) {
      const email = render({ kind, cancelKind: "recipient_removed" });
      expect(`${email.subject}${email.text}${email.html}`).not.toContain("\u2014");
    }
  });
});
