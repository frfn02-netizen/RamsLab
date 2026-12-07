import { describe, expect, it } from "vitest";

import { safeMeetingUrl } from "@/lib/meetings/mode";
import { selectUpcomingMeetings } from "@/lib/meetings/next-meeting";
import type { MeetingCalendarEvent } from "@/types/meetings";

const NOW = new Date("2031-03-01T09:00:00.000Z").getTime();

function event(
  overrides: Partial<MeetingCalendarEvent> & { _id: string },
): MeetingCalendarEvent {
  return {
    title: overrides._id,
    startAt: "2031-03-02T09:00:00.000Z",
    endAt: "2031-03-02T10:00:00.000Z",
    createdBy: null,
    canViewDetails: true,
    ...overrides,
  };
}

describe("selectUpcomingMeetings", () => {
  it("puts ongoing meetings first, then the nearest upcoming ones", () => {
    const selected = selectUpcomingMeetings(
      [
        event({ _id: "later", startAt: "2031-03-03T09:00:00.000Z" }),
        event({ _id: "next", startAt: "2031-03-02T09:00:00.000Z" }),
        event({
          _id: "ongoing",
          startAt: "2031-03-01T08:30:00.000Z",
          endAt: "2031-03-01T09:30:00.000Z",
        }),
      ],
      NOW,
    );

    expect(selected.map((meeting) => meeting._id)).toEqual([
      "ongoing",
      "next",
      "later",
    ]);
  });

  it("drops cancelled, ended, and detail-restricted meetings", () => {
    const selected = selectUpcomingMeetings(
      [
        event({ _id: "cancelled", status: "CANCELLED" }),
        event({
          _id: "ended",
          startAt: "2031-03-01T07:00:00.000Z",
          endAt: "2031-03-01T08:00:00.000Z",
        }),
        event({ _id: "restricted", canViewDetails: false }),
      ],
      NOW,
    );

    expect(selected).toEqual([]);
  });

  it("returns at most the requested number of meetings", () => {
    const meetings = Array.from({ length: 5 }, (_, index) =>
      event({
        _id: `meeting-${index}`,
        startAt: `2031-03-0${index + 2}T09:00:00.000Z`,
      }),
    );

    expect(selectUpcomingMeetings(meetings, NOW)).toHaveLength(3);
    expect(selectUpcomingMeetings(meetings, NOW, 2)).toHaveLength(2);
    expect(selectUpcomingMeetings(meetings, NOW, 0)).toEqual([]);
  });
});

describe("safeMeetingUrl", () => {
  it("keeps real hosts and rejects single-label ones", () => {
    expect(safeMeetingUrl("https://meet.google.com/abc-defg-hij")).toBe(
      "https://meet.google.com/abc-defg-hij",
    );
    expect(safeMeetingUrl("https://gmeet/")).toBeNull();
    expect(safeMeetingUrl("https://gmeet")).toBeNull();
    expect(safeMeetingUrl("javascript:alert(1)")).toBeNull();
    expect(safeMeetingUrl(null)).toBeNull();
  });
});
