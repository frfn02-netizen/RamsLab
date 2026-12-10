import { describe, expect, it, vi } from "vitest";

import { readMeetingReminderConfig } from "../src/config/meeting-reminders.js";
import {
  DEFAULT_MEETING_REMINDER_INTERVALS_MINUTES,
  MEETING_REMINDER_DEFAULT_CRON_SCHEDULE,
  MEETING_REMINDER_TIMEZONE,
} from "../src/modules/meeting-reminders/meeting-reminder.constants.js";
import {
  computeScheduledFor,
  getReminderGraceMinutes,
  isInitialReminderWindowOpen,
  nextRetryDelayMs,
} from "../src/modules/meeting-reminders/meeting-reminder.service.js";
import { classifyProviderFailure } from "../src/modules/meeting-reminders/meeting-reminder.channel.js";
import {
  filterEligibleReminderRecipients,
  meetingReminderUserIds,
} from "../src/modules/meeting-reminders/meeting-reminder.recipients.js";
import {
  escapeHtml,
  formatReminderDateTime,
  formatReminderLeadTime,
  renderMeetingReminderEmail,
} from "../src/modules/meeting-reminders/meeting-reminder.template.js";
import type { Meeting } from "../src/modules/meetings/meeting.types.js";
import type { UserReminderContact } from "../src/modules/users/user.types.js";
import { ObjectId } from "mongodb";

const silentLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
};

function runtimeConfig(overrides: Record<string, unknown> = {}) {
  return {
    intervals: [...DEFAULT_MEETING_REMINDER_INTERVALS_MINUTES],
    cronSchedule: MEETING_REMINDER_DEFAULT_CRON_SCHEDULE,
    pollMs: 60_000,
    timezone: MEETING_REMINDER_TIMEZONE,
    maxAttempts: 4,
    leaseMs: 120_000,
    retryBaseMs: 60_000,
    retryCapMs: 900_000,
    ...overrides,
  };
}

function user(
  id: string,
  role: UserReminderContact["role"],
  isActive = true,
  email = `${id}@example.com`,
): UserReminderContact {
  return {
    _id: new ObjectId(id),
    email,
    role,
    isActive,
    displayName: `User ${id.slice(-4)}`,
  };
}

describe("meeting reminder configuration", () => {
  it("defaults to the approved timezone and limits", () => {
    const config = readMeetingReminderConfig({});

    expect(config).toMatchObject({
      intervals: [1440, 60, 15],
      cronSchedule: "* * * * *",
      timezone: "Asia/Jakarta",
      pollMs: 60_000,
      maxAttempts: 4,
      leaseMs: 120_000,
      retryBaseMs: 60_000,
      retryCapMs: 900_000,
    });
  });

  it("accepts comma-separated interval and cron overrides", () => {
    const config = readMeetingReminderConfig({
      MEETING_REMINDER_INTERVALS_MINUTES: "30, 5, 30",
      MEETING_REMINDER_CRON_SCHEDULE: "*/5 * * * *",
    });

    expect(config.intervals).toEqual([30, 5]);
    expect(config.cronSchedule).toBe("*/5 * * * *");
  });

  it("accepts explicit integer settings", () => {
    const config = readMeetingReminderConfig({
      MEETING_REMINDER_POLL_MS: "5000",
      MEETING_REMINDER_TIMEZONE: "Asia/Jakarta",
      MEETING_REMINDER_MAX_ATTEMPTS: "3",
      MEETING_REMINDER_LEASE_MS: "30000",
      MEETING_REMINDER_RETRY_BASE_MS: "1000",
      MEETING_REMINDER_RETRY_CAP_MS: "8000",
    });

    expect(config).toMatchObject({
      pollMs: 5000,
      maxAttempts: 3,
      leaseMs: 30000,
      retryBaseMs: 1000,
      retryCapMs: 8000,
    });
  });

  it("rejects invalid numbers, timezones, and retry ranges", () => {
    expect(() =>
      readMeetingReminderConfig({ MEETING_REMINDER_POLL_MS: "0" }),
    ).toThrow("MEETING_REMINDER_POLL_MS");

    expect(() =>
      readMeetingReminderConfig({ MEETING_REMINDER_TIMEZONE: "Not/AZone" }),
    ).toThrow("MEETING_REMINDER_TIMEZONE");

    expect(() =>
      readMeetingReminderConfig({ MEETING_REMINDER_MAX_ATTEMPTS: "11" }),
    ).toThrow("MEETING_REMINDER_MAX_ATTEMPTS");

    expect(() =>
      readMeetingReminderConfig({
        MEETING_REMINDER_RETRY_BASE_MS: "5000",
        MEETING_REMINDER_RETRY_CAP_MS: "1000",
      }),
    ).toThrow("MEETING_REMINDER_RETRY_CAP_MS");
  });

  it("rejects invalid interval lists and cron schedules", () => {
    for (const invalid of ["0", "abc", ",", "10081", "1.5"]) {
      expect(() =>
        readMeetingReminderConfig({
          MEETING_REMINDER_INTERVALS_MINUTES: invalid,
        }),
      ).toThrow("MEETING_REMINDER_INTERVALS_MINUTES");
    }

    expect(() =>
      readMeetingReminderConfig({
        MEETING_REMINDER_CRON_SCHEDULE: "not a cron expression",
      }),
    ).toThrow("MEETING_REMINDER_CRON_SCHEDULE");
  });
});

describe("reminder interval and grace calculations", () => {
  const startAt = new Date("2030-06-01T12:00:00.000Z");

  it("computes the three approved default intervals", () => {
    expect(DEFAULT_MEETING_REMINDER_INTERVALS_MINUTES).toEqual([1440, 60, 15]);
    expect(computeScheduledFor(startAt, 1440).toISOString()).toBe(
      "2030-05-31T12:00:00.000Z",
    );
    expect(computeScheduledFor(startAt, 60).toISOString()).toBe(
      "2030-06-01T11:00:00.000Z",
    );
    expect(computeScheduledFor(startAt, 15).toISOString()).toBe(
      "2030-06-01T11:45:00.000Z",
    );
  });

  it("uses the approved grace windows", () => {
    expect(getReminderGraceMinutes(1440)).toBe(60);
    expect(getReminderGraceMinutes(60)).toBe(10);
    expect(getReminderGraceMinutes(15)).toBe(5);
  });

  it("computes proportional grace windows for custom intervals", () => {
    expect(getReminderGraceMinutes(30)).toBe(10);
    expect(getReminderGraceMinutes(5)).toBe(2);
    expect(getReminderGraceMinutes(1)).toBe(2);
    expect(getReminderGraceMinutes(120)).toBe(40);
    expect(getReminderGraceMinutes(10080)).toBe(60);
  });

  it("closes the grace window exactly at its boundary and at startAt", () => {
    const scheduledFor = computeScheduledFor(startAt, 60);

    expect(
      isInitialReminderWindowOpen({
        now: new Date(scheduledFor.getTime() + 10 * 60_000),
        startAt,
        scheduledFor,
        intervalMinutes: 60,
      }),
    ).toBe(true);

    expect(
      isInitialReminderWindowOpen({
        now: new Date(scheduledFor.getTime() + 10 * 60_000 + 1),
        startAt,
        scheduledFor,
        intervalMinutes: 60,
      }),
    ).toBe(false);

    expect(
      isInitialReminderWindowOpen({
        now: startAt,
        startAt,
        scheduledFor,
        intervalMinutes: 60,
      }),
    ).toBe(false);
  });

  it("keeps the 15-minute reminder valid until T-10m", () => {
    const scheduledFor = computeScheduledFor(startAt, 15);

    expect(
      isInitialReminderWindowOpen({
        now: new Date(scheduledFor.getTime() + 5 * 60_000),
        startAt,
        scheduledFor,
        intervalMinutes: 15,
      }),
    ).toBe(true);

    expect(
      isInitialReminderWindowOpen({
        now: new Date(scheduledFor.getTime() + 5 * 60_000 + 1),
        startAt,
        scheduledFor,
        intervalMinutes: 15,
      }),
    ).toBe(false);

    expect(
      isInitialReminderWindowOpen({
        now: new Date(startAt.getTime() - 10 * 60_000),
        startAt,
        scheduledFor,
        intervalMinutes: 15,
      }),
    ).toBe(true);

    expect(
      isInitialReminderWindowOpen({
        now: new Date(startAt.getTime() - 10 * 60_000 + 1),
        startAt,
        scheduledFor,
        intervalMinutes: 15,
      }),
    ).toBe(false);
  });
});

describe("retry classification and backoff", () => {
  it("retries only explicit 429 rejections", () => {
    expect(
      classifyProviderFailure({
        reason: "provider_error",
        httpStatus: 429,
      }),
    ).toBe("retryable");
  });

  it("treats definitive provider rejections as rejected", () => {
    expect(
      classifyProviderFailure({
        reason: "provider_error",
        httpStatus: 400,
      }),
    ).toBe("rejected");
    expect(classifyProviderFailure({ reason: "authentication_failed" })).toBe(
      "rejected",
    );
    expect(classifyProviderFailure({ reason: "envelope_rejected" })).toBe(
      "rejected",
    );
    expect(classifyProviderFailure({ reason: "not_configured" })).toBe(
      "rejected",
    );
    expect(
      classifyProviderFailure({ reason: "invalid_recipient_address" }),
    ).toBe("rejected");
  });

  it("treats post-transmission uncertainty as ambiguous", () => {
    for (const result of [
      { reason: "timeout" as const },
      { reason: "connection_failed" as const },
      { reason: "invalid_response" as const },
      { reason: "provider_error" as const, httpStatus: 500 },
      { reason: "provider_error" as const, httpStatus: 503 },
      { reason: "provider_error" as const },
    ]) {
      expect(classifyProviderFailure(result)).toBe("ambiguous");
    }
  });

  it("applies exponential backoff and the configured cap", () => {
    const config = runtimeConfig();

    expect(nextRetryDelayMs(1, config)).toBe(60_000);
    expect(nextRetryDelayMs(2, config)).toBe(120_000);
    expect(nextRetryDelayMs(3, config)).toBe(240_000);
    expect(nextRetryDelayMs(10, config)).toBe(900_000);
  });
});

describe("recipient resolution rules", () => {
  const organizerId = "000000000000000000000001";
  const participantId = "000000000000000000000002";

  it("keeps recipients to ADMIN and DOSEN", () => {
    const recipients = filterEligibleReminderRecipients([
      user(organizerId, "DOSEN"),
      user(participantId, "ADMIN"),
      user(participantId, "ADMIN"),
      user("000000000000000000000003", "ALUMNI"),
      user("000000000000000000000004", "DOSEN", false),
      user("000000000000000000000005", "STUDENT"),
    ]);

    expect(recipients.map((recipient) => recipient.userId)).toEqual([
      organizerId,
      participantId,
    ]);
  });

  it("builds a deduplicated organizer plus participant id set", () => {
    const meeting = {
      _id: new ObjectId(),
      createdBy: new ObjectId(organizerId),
      organizerId: new ObjectId(organizerId),
      participantIds: [
        new ObjectId(organizerId),
        new ObjectId(participantId),
        new ObjectId(participantId),
      ],
    } as Meeting;

    expect(meetingReminderUserIds(meeting).map((id) => id.toString())).toEqual([
      organizerId,
      participantId,
    ]);
  });
});

describe("email template", () => {
  const meeting = {
    _id: new ObjectId("000000000000000000000010"),
    title: "Research sync <script>alert(1)</script>",
    description: "Discuss <b>progress</b> & next steps",
    startAt: new Date("2026-01-01T17:30:00.000Z"),
    endAt: new Date("2026-01-01T18:30:00.000Z"),
    location: "Meeting Room 1",
    meetingLink: "https://meet.example.com/abc",
  } as Meeting;

  const recipient = {
    userId: "000000000000000000000011",
    email: "recipient@example.com",
    displayName: "Recipient",
    role: "DOSEN" as const,
  };

  it("formats Asia/Jakarta time across the UTC day boundary", () => {
    const formatted = formatReminderDateTime(meeting.startAt, "Asia/Jakarta");

    expect(formatted).toContain("02 January 2026");
    expect(formatted).toContain("00:30");
    expect(formatted).toContain("Asia/Jakarta");
  });

  it("escapes HTML interpolation", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;",
    );
  });

  it("renders the title, time, duration, organizer, link, and detail URL", () => {
    const rendered = renderMeetingReminderEmail({
      meeting,
      recipient,
      organizerName: "Organizer <Name>",
      timezone: "Asia/Jakarta",
      intervalMinutes: 15,
    });

    expect(rendered.subject).not.toContain("\n");
    expect(rendered.subject).toContain("in 15 minutes");
    expect(rendered.text).toContain("Research sync");
    expect(rendered.text).toContain("It starts in 15 minutes.");
    expect(rendered.text).toContain("Meeting details");
    expect(rendered.text).toContain("When:");
    expect(rendered.text).toContain("02 January 2026");
    expect(rendered.text).toContain("00:30");
    expect(rendered.text).toContain("01:30");
    expect(rendered.text).toContain("Asia/Jakarta");
    expect(rendered.text).toContain("Duration: 1 hour");
    expect(rendered.text).toContain("Format / Location: Meeting Room 1");
    expect(rendered.text).toContain("Organizer <Name>");
    expect(rendered.text).toContain("https://meet.example.com/abc");
    expect(rendered.text).toContain("/meetings/000000000000000000000010");
    expect(rendered.html).toContain("<!DOCTYPE html>");
    expect(rendered.html).toContain("bgcolor=\"#F6F5F2\"");
    expect(rendered.html).toContain("#8B1E24");
    expect(rendered.html).toContain("Starts in 15 minutes");
    expect(rendered.html).toContain("View Meeting in RAMS");
    expect(rendered.html).toContain("Meeting Room 1");
    expect(rendered.html).toContain("It starts in 15 minutes.");
    expect(rendered.html).toContain("&lt;script&gt;");
    expect(rendered.html).toContain("&lt;b&gt;progress&lt;/b&gt; &amp;");
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).not.toContain("<b>progress</b>");
  });

  it("keeps plain text and HTML detail labels in parity", () => {
    const rendered = renderMeetingReminderEmail({
      meeting,
      recipient,
      organizerName: "Organizer",
      primaryPicNames: ["Dr. Other", "Dr. Third"],
      timezone: "Asia/Jakarta",
      intervalMinutes: 1440,
    });

    for (const label of [
      "When",
      "Duration",
      "Format / Location",
      "Primary PIC",
      "Organizer",
    ]) {
      expect(rendered.text).toContain(`${label}:`);
      expect(rendered.html).toContain(label);
    }
    expect(rendered.text).toContain("It starts in 24 hours.");
    expect(rendered.html).toContain("Starts in 24 hours");
    expect(rendered.text).toContain("View the meeting in RAMS:");
    expect(rendered.html).toContain("View Meeting in RAMS");
  });

  it("escapes dynamic names and locations in the HTML body", () => {
    const rendered = renderMeetingReminderEmail({
      meeting: {
        ...meeting,
        location: "Room <b>1</b>",
      } as Meeting,
      recipient,
      organizerName: "Organizer <Name>",
      primaryPicNames: ["Dr. Other & <Co>"],
      timezone: "Asia/Jakarta",
      intervalMinutes: 15,
    });

    expect(rendered.html).not.toContain("<b>1</b>");
    expect(rendered.html).toContain("Room &lt;b&gt;1&lt;/b&gt;");
    expect(rendered.html).toContain("Organizer &lt;Name&gt;");
    expect(rendered.html).toContain("Dr. Other &amp; &lt;Co&gt;");
    expect(rendered.html).not.toContain("<Name>");
    expect(rendered.html).not.toContain("<Co>");
  });

  it("omits the format row when there is no location or link", () => {
    const rendered = renderMeetingReminderEmail({
      meeting: {
        ...meeting,
        location: null,
        meetingLink: null,
      } as Meeting,
      recipient,
      organizerName: "Organizer",
      timezone: "Asia/Jakarta",
      intervalMinutes: 15,
    });

    expect(rendered.text).not.toContain("Format / Location:");
    expect(rendered.html).not.toContain("Format / Location");
  });

  it("renders every primary PIC name in text and HTML", () => {
    const rendered = renderMeetingReminderEmail({
      meeting,
      recipient,
      organizerName: "Organizer",
      primaryPicNames: ["Dr. Other", "Dr. Third"],
      timezone: "Asia/Jakarta",
      intervalMinutes: 15,
    });

    expect(rendered.text).toContain("Primary PIC: Dr. Other, Dr. Third");
    expect(rendered.html).toContain("Primary PIC");
    expect(rendered.html).toContain("Dr. Other, Dr. Third");
  });

  it("omits the primary PIC line when no name is known", () => {
    const rendered = renderMeetingReminderEmail({
      meeting,
      recipient,
      organizerName: "Organizer",
      primaryPicNames: [],
      timezone: "Asia/Jakarta",
      intervalMinutes: 15,
    });

    expect(rendered.text).not.toContain("Primary PIC:");
    expect(rendered.html).not.toContain("Primary PIC:");
  });

  it("labels each configured lead time clearly", () => {
    expect(formatReminderLeadTime(1440)).toBe("in 24 hours");
    expect(formatReminderLeadTime(120)).toBe("in 2 hours");
    expect(formatReminderLeadTime(60)).toBe("in 1 hour");
    expect(formatReminderLeadTime(30)).toBe("in 30 minutes");
    expect(formatReminderLeadTime(15)).toBe("in 15 minutes");
    expect(formatReminderLeadTime(5)).toBe("in 5 minutes");
  });

  it("omits unsafe meeting links", () => {
    const rendered = renderMeetingReminderEmail({
      meeting: { ...meeting, meetingLink: "javascript:alert(1)" } as Meeting,
      recipient,
      organizerName: "Organizer",
      timezone: "Asia/Jakarta",
      intervalMinutes: 1440,
    });

    expect(rendered.text).not.toContain("javascript:");
    expect(rendered.html).not.toContain("javascript:");
  });
});
