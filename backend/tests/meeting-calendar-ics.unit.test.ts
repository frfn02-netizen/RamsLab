import { describe, expect, it } from "vitest";

import {
  calendarContentType,
  calendarFilename,
  calendarMethodFor,
  escapeIcsText,
  formatIcsUtc,
  generateMeetingCalendarIcs,
  meetingCalendarUid,
} from "../src/modules/meetings/calendar-ics.js";

const MEETING_ID = "0000000000000000000000c1";
const NOW = new Date("2031-01-02T03:04:05.000Z");
const START = new Date("2031-03-04T02:00:00.000Z");
const END = new Date("2031-03-04T03:30:00.000Z");

function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    meeting: {
      _id: MEETING_ID,
      title: "Planning sync",
      description: "Agenda, notes; follow-up",
      mode: "ONLINE" as const,
      location: null,
      meetingLink: "https://meet.google.com/abc-defg-hij",
      startAt: START,
      endAt: END,
      calendarSequence: 2,
      ...overrides,
    },
    organizer: {
      email: "organizer@rams.test",
      name: "Organizer Name",
    },
    attendees: [
      { email: "participant@rams.test", name: "Participant" },
      { email: "invalid-email", name: "Ignored" },
      { email: "PARTICIPANT@rams.test", name: "Duplicate" },
      { email: "organizer@rams.test", name: "Organizer duplicate" },
      { email: "external@rams.test" },
    ],
    now: NOW,
  };
}

describe("calendar ICS generator", () => {
  it("formats UTC timestamps deterministically", () => {
    expect(formatIcsUtc(new Date("2031-03-04T02:05:09.999Z"))).toBe(
      "20310304T020509Z",
    );
    expect(formatIcsUtc(NOW)).toBe("20310102T030405Z");
  });

  it("uses a stable UID and serialized SEQUENCE", () => {
    const first = generateMeetingCalendarIcs(baseInput());
    const second = generateMeetingCalendarIcs(baseInput());

    expect(first).toBe(second);
    expect(meetingCalendarUid(MEETING_ID)).toBe(
      `meeting-${MEETING_ID}@rams.co.id`,
    );
    expect(first).toContain(`UID:meeting-${MEETING_ID}@rams.co.id\r\n`);
    expect(first).toContain("SEQUENCE:2\r\n");
    expect(first.endsWith("\r\n")).toBe(true);
    expect(first.split("\r\n").every((line) => !line.includes("\n"))).toBe(
      true,
    );
  });

  it("defaults legacy SEQUENCE to zero", () => {
    const ics = generateMeetingCalendarIcs(
      baseInput({ calendarSequence: undefined }),
    );
    expect(ics).toContain("SEQUENCE:0\r\n");
  });

  it("escapes RFC 5545 text values", () => {
    expect(escapeIcsText("a\\b;c,d\ne\r\nf")).toBe(
      "a\\\\b\\;c\\,d\\ne\\nf",
    );

    const ics = generateMeetingCalendarIcs(
      baseInput({
        title: "Sync, day; one\\two",
        description: "Line one\nLine two, with; punctuation",
      }),
    );
    expect(ics).toContain("SUMMARY:Sync\\, day\\; one\\\\two\r\n");
    expect(ics).toContain(
      "DESCRIPTION:Line one\\nLine two\\, with\\; punctuation" +
        "\\n\\nMeeting link: https://meet.google.com/abc-defg-hij\r\n",
    );
  });

  it("emits REQUEST for active meetings and CANCEL for cancelled meetings", () => {
    const request = generateMeetingCalendarIcs(baseInput());
    expect(request).toContain("METHOD:REQUEST\r\n");
    expect(calendarContentType("REQUEST")).toBe(
      "text/calendar; charset=utf-8; method=REQUEST",
    );

    const cancelled = generateMeetingCalendarIcs(
      baseInput({
        cancelledAt: new Date("2031-02-01T00:00:00.000Z"),
        cancellationReason: "Schedule conflict",
      }),
    );
    expect(cancelled).toContain("METHOD:CANCEL\r\n");
    expect(calendarMethodFor({ cancelledAt: new Date() })).toBe("CANCEL");
    expect(calendarContentType("CANCEL")).toBe(
      "text/calendar; charset=utf-8; method=CANCEL",
    );
    expect(calendarFilename(MEETING_ID)).toBe(
      `rams-meeting-${MEETING_ID}.ics`,
    );
  });

  it("includes organizer and only valid, deduplicated attendees", () => {
    const ics = generateMeetingCalendarIcs(baseInput());

    expect(ics).toContain(
      'ORGANIZER;CN="Organizer Name":mailto:organizer@rams.test\r\n',
    );
    expect(ics).toContain(
      'ATTENDEE;CN="Participant";ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION:mailto:participant@rams.test\r\n',
    );
    expect(ics).not.toContain("CN=\"Duplicate\"");
    expect(ics).toContain(
      'ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION:mailto:external@rams.test\r\n',
    );
    expect(ics).not.toContain("invalid-email");
    expect(ics.match(/mailto:participant@rams\.test/gi)).toHaveLength(1);
    expect(ics.match(/mailto:organizer@rams\.test/gi)).toHaveLength(1);
  });

  it("keeps online links out of LOCATION and uses the venue for offline events", () => {
    // Calendars treat LOCATION as a place and offer directions to it, so an
    // online meeting carries its link in URL and DESCRIPTION only.
    const online = generateMeetingCalendarIcs(baseInput());
    expect(online).not.toContain("LOCATION:");
    expect(online).toContain("URL:https://meet.google.com/abc-defg-hij\r\n");
    expect(online).toMatch(
      /DESCRIPTION:[^\r\n]*Meeting link: https:\/\/meet\.google\.com\/abc-defg-hij\r\n/,
    );

    const offline = generateMeetingCalendarIcs(
      baseInput({
        mode: "OFFLINE",
        location: "Meeting Room, Building A",
        meetingLink: "https://meet.google.com/ignored-offline",
      }),
    );
    expect(offline).toContain("LOCATION:Meeting Room\\, Building A\r\n");
    expect(offline).not.toContain("ignored-offline");
    expect(offline).not.toContain("URL:");
  });
});
