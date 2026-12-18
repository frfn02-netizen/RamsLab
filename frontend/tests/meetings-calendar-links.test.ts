import { describe, expect, it } from "vitest";

import {
  buildGoogleCalendarUrl,
  buildOutlookCalendarUrl,
} from "@/lib/meetings/calendar-links";

const meeting = {
  title: "Calendar link sync",
  description: "Review milestones",
  mode: "ONLINE" as const,
  location: null,
  meetingLink: "https://meet.google.com/calendar-link",
  startAt: "2031-03-04T02:00:00.000Z",
  endAt: "2031-03-04T03:30:00.000Z",
};

describe("meeting calendar links", () => {
  it("adds an encoded authuser hint for Gmail users", () => {
    const url = new URL(
      buildGoogleCalendarUrl(meeting, "  Fadhil.Rams+test@Gmail.COM  "),
    );

    expect(url.searchParams.get("authuser")).toBe(
      "Fadhil.Rams+test@Gmail.COM",
    );
    expect(url.search).toContain(
      "authuser=Fadhil.Rams%2Btest%40Gmail.COM",
    );
  });

  it("omits authuser for non-Gmail and missing email addresses", () => {
    for (const email of ["dosen@its.ac.id", "user@yahoo.com", "", "   ", undefined, null]) {
      const url = new URL(buildGoogleCalendarUrl(meeting, email));
      expect(url.searchParams.has("authuser")).toBe(false);
      expect(url.search).not.toContain("authuser=");
    }
  });

  it("leaves Outlook links untouched by the Gmail authuser hint", () => {
    const workUrl = new URL(
      buildOutlookCalendarUrl(meeting, "work"),
    );
    const personalUrl = new URL(
      buildOutlookCalendarUrl(meeting, "personal"),
    );

    expect(workUrl.searchParams.has("authuser")).toBe(false);
    expect(personalUrl.searchParams.has("authuser")).toBe(false);
    expect(workUrl.origin).toBe("https://outlook.office.com");
    expect(personalUrl.origin).toBe("https://outlook.live.com");
  });
});
