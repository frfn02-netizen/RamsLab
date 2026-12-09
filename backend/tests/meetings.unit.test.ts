import { ObjectId } from "mongodb";
import { describe, expect, it } from "vitest";
import {
  cancelMeetingSchema,
  conflictCheckSchema,
  createMeetingSchema,
  updateMeetingSchema,
} from "../src/modules/meetings/meeting.schema.js";
import {
  MAX_RECURRENCE_INSTANCES,
  RECURRENCE_LIMIT_MESSAGE,
  RECURRENCE_UNTIL_MESSAGE,
  assertMeetingNotEnded,
  assertMeetingWindow,
  generateRecurringMeetingDates,
  getMeetingStatus,
  meetingPrimaryPicIds,
} from "../src/modules/meetings/meeting.service.js";

const USER_ID = "00000000000000000000a002";
const OTHER_ID = "00000000000000000000a001";
const BASE_CREATE = {
  clientName: "PT Test Client",
  mode: "OFFLINE" as const,
  location: "Meeting Room 1",
  primaryPicId: USER_ID,
  picIds: [USER_ID],
  startAt: "2030-01-01T09:00:00.000Z",
  endAt: "2030-01-01T10:00:00.000Z",
};

describe("meeting schema", () => {
  it("accepts a valid meeting payload", () => {
    const parsed = createMeetingSchema.parse({
      ...BASE_CREATE,
      title: "Weekly review",
      description: "Discuss progress",
      mode: "ONLINE",
      location: null,
      participantIds: [USER_ID, OTHER_ID, USER_ID],
      meetingLink: "https://meet.google.com/abc-defg-hij",
    });

    expect(parsed.title).toBe("Weekly review");
    expect(parsed.startAt).toBeInstanceOf(Date);
    expect(parsed.endAt).toBeInstanceOf(Date);
    expect(parsed.meetingLink).toBe("https://meet.google.com/abc-defg-hij");
    expect(parsed).not.toHaveProperty("visibility");
  });

  it("ignores the removed legacy visibility option", () => {
    const parsed = createMeetingSchema.parse({
      ...BASE_CREATE,
      title: "Legacy review",
      visibility: "PRIVATE",
    });

    expect(parsed).not.toHaveProperty("visibility");
  });

  it("does not accept ownership fields through meeting create input", () => {
    const parsed = createMeetingSchema.parse({
      ...BASE_CREATE,
      title: "Ownership-safe meeting",
      createdBy: OTHER_ID,
      organizerId: OTHER_ID,
    });

    expect(parsed).not.toHaveProperty("createdBy");
    expect(parsed).not.toHaveProperty("organizerId");
  });

  it("rejects an empty title", () => {
    expect(
      createMeetingSchema.safeParse({
        ...BASE_CREATE,
        title: "   ",
      }).success,
    ).toBe(false);
  });

  it("rejects duplicate-invalid participant ids", () => {
    expect(
      createMeetingSchema.safeParse({
        ...BASE_CREATE,
        title: "Review",
        participantIds: ["not-an-object-id"],
      }).success,
    ).toBe(false);
  });

  it("rejects duplicate PIC ids", () => {
    expect(
      createMeetingSchema.safeParse({
        ...BASE_CREATE,
        title: "Duplicate PICs",
        picIds: [USER_ID, USER_ID],
      }).success,
    ).toBe(false);
  });

  it("requires the primary PIC to be included in the PIC list", () => {
    expect(
      createMeetingSchema.safeParse({
        ...BASE_CREATE,
        title: "Missing primary PIC",
        primaryPicId: USER_ID,
        picIds: [OTHER_ID],
      }).success,
    ).toBe(false);
  });

  it("accepts multiple primary PICs through the canonical array field", () => {
    const parsed = createMeetingSchema.parse({
      ...BASE_CREATE,
      title: "Multiple PICs",
      primaryPicIds: [USER_ID, OTHER_ID],
      picIds: [USER_ID, OTHER_ID],
    });

    expect(parsed.primaryPicIds).toEqual([USER_ID, OTHER_ID]);
  });

  it("accepts a legacy single primaryPicId without the array field", () => {
    const parsed = createMeetingSchema.parse({
      ...BASE_CREATE,
      title: "Legacy PIC",
    });

    expect(parsed.primaryPicId).toBe(USER_ID);
    expect(parsed.primaryPicIds).toBeUndefined();
  });

  it("rejects a meeting with no primary PIC at all", () => {
    const { primaryPicId: _primaryPicId, ...withoutPic } = BASE_CREATE;
    void _primaryPicId;

    expect(
      createMeetingSchema.safeParse({
        ...withoutPic,
        title: "No PIC",
      }).success,
    ).toBe(false);
  });

  it("rejects duplicate primary PIC ids", () => {
    expect(
      createMeetingSchema.safeParse({
        ...BASE_CREATE,
        title: "Duplicate primary PICs",
        primaryPicIds: [USER_ID, USER_ID],
        picIds: [USER_ID],
      }).success,
    ).toBe(false);
  });

  it("requires every primary PIC to be included in the PIC list", () => {
    expect(
      createMeetingSchema.safeParse({
        ...BASE_CREATE,
        title: "One primary PIC is missing",
        primaryPicIds: [USER_ID, OTHER_ID],
        picIds: [USER_ID],
      }).success,
    ).toBe(false);
  });

  it("validates multi-PIC updates against the updated PIC list", () => {
    expect(
      updateMeetingSchema.safeParse({
        primaryPicIds: [USER_ID, OTHER_ID],
        picIds: [USER_ID, OTHER_ID],
      }).success,
    ).toBe(true);
    expect(
      updateMeetingSchema.safeParse({
        primaryPicIds: [USER_ID, OTHER_ID],
        picIds: [USER_ID],
      }).success,
    ).toBe(false);
    expect(
      updateMeetingSchema.safeParse({ primaryPicIds: [] }).success,
    ).toBe(false);
  });

  it("rejects non-HTTP meeting links", () => {
    expect(
      createMeetingSchema.safeParse({
        ...BASE_CREATE,
        title: "Review",
        mode: "ONLINE",
        location: null,
        meetingLink: "javascript:alert(1)",
      }).success,
    ).toBe(false);
  });

  it("makes the client optional and normalizes blank input to null", () => {
    const { clientName: _clientName, ...withoutClient } = BASE_CREATE;
    void _clientName;

    const missing = createMeetingSchema.parse({
      ...withoutClient,
      title: "Review",
    });
    expect(missing.clientName).toBeNull();

    const blank = createMeetingSchema.parse({
      ...withoutClient,
      title: "Review",
      clientName: "   ",
    });
    expect(blank.clientName).toBeNull();

    const trimmed = createMeetingSchema.parse({
      ...withoutClient,
      title: "Review",
      clientName: "  Acme  ",
    });
    expect(trimmed.clientName).toBe("Acme");
  });

  it("normalizes an empty client to null on update and leaves it untouched when omitted", () => {
    expect(updateMeetingSchema.parse({ title: "Updated" })).not.toHaveProperty(
      "clientName",
    );
    expect(updateMeetingSchema.parse({ clientName: "  " }).clientName).toBeNull();
    expect(updateMeetingSchema.parse({ clientName: null }).clientName).toBeNull();
    expect(updateMeetingSchema.parse({ clientName: " Acme " }).clientName).toBe(
      "Acme",
    );
  });

  it("validates, lowercases, and dedupes manual internal participants", () => {
    const parsed = createMeetingSchema.parse({
      ...BASE_CREATE,
      title: "Manual participants",
      manualInternalParticipants: [
        "  Guest@Rams.Test ",
        "guest@rams.test",
        "second@rams.test",
      ],
    });

    expect(parsed.manualInternalParticipants).toEqual([
      "guest@rams.test",
      "second@rams.test",
    ]);

    expect(
      createMeetingSchema.safeParse({
        ...BASE_CREATE,
        title: "Invalid manual participant",
        manualInternalParticipants: ["not-an-email"],
      }).success,
    ).toBe(false);
  });

  it("rejects an invalid meeting mode", () => {
    expect(
      createMeetingSchema.safeParse({
        ...BASE_CREATE,
        title: "Review",
        mode: "HYBRID",
      }).success,
    ).toBe(false);
  });

  it("requires a location for offline meetings", () => {
    expect(
      createMeetingSchema.safeParse({
        ...BASE_CREATE,
        title: "Review",
        location: "",
      }).success,
    ).toBe(false);
  });

  it("requires a valid URL for online meetings", () => {
    expect(
      createMeetingSchema.safeParse({
        ...BASE_CREATE,
        title: "Review",
        mode: "ONLINE",
        location: null,
        meetingLink: null,
      }).success,
    ).toBe(false);
  });

  it("rejects meeting links that have no real domain", () => {
    for (const meetingLink of [
      "https://gmeet/",
      "https://gmeet",
      "http://localhost/meet",
    ]) {
      expect(
        createMeetingSchema.safeParse({
          ...BASE_CREATE,
          title: "Review",
          mode: "ONLINE",
          location: null,
          meetingLink,
        }).success,
      ).toBe(false);
    }
  });

  it("keeps dotted hosts and IP literals valid for meeting links", () => {
    for (const meetingLink of [
      "https://meet.google.com/abc-defg-hij",
      "http://127.0.0.1:3000/meet",
    ]) {
      expect(
        createMeetingSchema.safeParse({
          ...BASE_CREATE,
          title: "Review",
          mode: "ONLINE",
          location: null,
          meetingLink,
        }).success,
      ).toBe(true);
    }
  });

  it("leaves an omitted meeting link untouched on update", () => {
    const parsed = updateMeetingSchema.parse({ title: "Updated" });
    expect(parsed).not.toHaveProperty("meetingLink");
  });

  it("accepts null to clear a meeting link", () => {
    const parsed = updateMeetingSchema.parse({ meetingLink: null });
    expect(parsed.meetingLink).toBeNull();
  });

  it("accepts an optimistic version for generic meeting updates", () => {
    const parsed = updateMeetingSchema.parse({
      title: "Versioned update",
      expectedUpdatedAt: "2030-01-01T09:00:00.000Z",
    });

    expect(parsed.expectedUpdatedAt).toEqual(
      new Date("2030-01-01T09:00:00.000Z"),
    );
  });

  it("requires both bounds for a conflict check", () => {
    expect(conflictCheckSchema.safeParse({}).success).toBe(false);
    expect(
      conflictCheckSchema.safeParse({
        startAt: "2030-01-01T09:00:00.000Z",
        endAt: "2030-01-01T10:00:00.000Z",
      }).success,
    ).toBe(true);
  });

  it("accepts a recurring series in a conflict check with a repeat until date", () => {
    const bounds = {
      startAt: "2030-01-01T09:00:00.000Z",
      endAt: "2030-01-01T10:00:00.000Z",
      picIds: [USER_ID],
    };

    expect(
      conflictCheckSchema.safeParse({
        ...bounds,
        recurrence: { frequency: "WEEKLY" },
      }).success,
    ).toBe(false);

    const parsed = conflictCheckSchema.parse({
      ...bounds,
      recurrence: { frequency: "MONTHLY", until: "2030-04-01" },
    });
    expect(parsed.recurrence).toEqual({
      frequency: "MONTHLY",
      until: "2030-04-01",
    });
  });

  it("defaults recurrence to a standalone meeting", () => {
    const parsed = createMeetingSchema.parse({
      ...BASE_CREATE,
      title: "One-off",
    });

    expect(parsed.recurrence).toEqual({ frequency: "NONE" });
  });

  it("requires a repeat until date for weekly and monthly meetings", () => {
    expect(
      createMeetingSchema.safeParse({
        ...BASE_CREATE,
        title: "Weekly without until",
        recurrence: { frequency: "WEEKLY" },
      }).success,
    ).toBe(false);

    expect(
      createMeetingSchema.safeParse({
        ...BASE_CREATE,
        title: "Weekly with until",
        recurrence: { frequency: "WEEKLY", until: "2030-02-01" },
      }).success,
    ).toBe(true);
  });

  it("rejects a repeat until date before the meeting start date", () => {
    expect(
      createMeetingSchema.safeParse({
        ...BASE_CREATE,
        title: "Invalid repeat window",
        recurrence: { frequency: "MONTHLY", until: "2029-12-31" },
      }).success,
    ).toBe(false);
  });
});

describe("recurring meeting dates", () => {
  it("generates weekly occurrences across month boundaries", () => {
    const occurrences = generateRecurringMeetingDates(
      new Date("2030-01-29T02:00:00.000Z"),
      new Date("2030-01-29T03:00:00.000Z"),
      { frequency: "WEEKLY", until: "2030-02-19" },
    );

    expect(occurrences.map((item) => item.startAt.toISOString())).toEqual([
      "2030-01-29T02:00:00.000Z",
      "2030-02-05T02:00:00.000Z",
      "2030-02-12T02:00:00.000Z",
      "2030-02-19T02:00:00.000Z",
    ]);
    for (const occurrence of occurrences) {
      expect(
        occurrence.endAt.getTime() - occurrence.startAt.getTime(),
      ).toBe(60 * 60 * 1000);
    }
  });

  it("clamps monthly occurrences to the end of shorter months", () => {
    const occurrences = generateRecurringMeetingDates(
      new Date("2030-01-31T02:00:00.000Z"),
      new Date("2030-01-31T03:00:00.000Z"),
      { frequency: "MONTHLY", until: "2030-04-30" },
    );

    expect(occurrences.map((item) => item.startAt.toISOString())).toEqual([
      "2030-01-31T02:00:00.000Z",
      "2030-02-28T02:00:00.000Z",
      "2030-03-31T02:00:00.000Z",
      "2030-04-30T02:00:00.000Z",
    ]);
  });

  it("rejects a series with more than the maximum number of occurrences", () => {
    expect(() =>
      generateRecurringMeetingDates(
        new Date("2030-01-01T02:00:00.000Z"),
        new Date("2030-01-01T03:00:00.000Z"),
        { frequency: "WEEKLY", until: "2030-12-31" },
      ),
    ).toThrow(RECURRENCE_LIMIT_MESSAGE);

    const exactlyAtCap = generateRecurringMeetingDates(
      new Date("2030-01-01T02:00:00.000Z"),
      new Date("2030-01-01T03:00:00.000Z"),
      {
        frequency: "WEEKLY",
        until: new Date(
          Date.UTC(2030, 0, 1) + (MAX_RECURRENCE_INSTANCES - 1) * 7 * 86_400_000,
        )
          .toISOString()
          .slice(0, 10),
      },
    );
    expect(exactlyAtCap).toHaveLength(MAX_RECURRENCE_INSTANCES);
  });

  it("rejects a repeat until date before the first occurrence", () => {
    expect(() =>
      generateRecurringMeetingDates(
        new Date("2030-01-10T02:00:00.000Z"),
        new Date("2030-01-10T03:00:00.000Z"),
        { frequency: "WEEKLY", until: "2030-01-01" },
      ),
    ).toThrow(RECURRENCE_UNTIL_MESSAGE);
  });
});

describe("meeting primary PIC normalization", () => {
  it("returns the canonical multi-PIC array when present", () => {
    const first = new ObjectId();
    const second = new ObjectId();

    expect(
      meetingPrimaryPicIds({
        primaryPicIds: [first, second],
        primaryPicId: first,
      }).map(String),
    ).toEqual([first.toString(), second.toString()]);
  });

  it("upgrades a legacy document that only stores primaryPicId", () => {
    const legacyId = new ObjectId();

    expect(
      meetingPrimaryPicIds({ primaryPicId: legacyId }).map(String),
    ).toEqual([legacyId.toString()]);
  });

  it("returns an empty list when no PIC is stored", () => {
    expect(meetingPrimaryPicIds({})).toEqual([]);
  });

  it("deduplicates repeated ids", () => {
    const id = new ObjectId();

    expect(
      meetingPrimaryPicIds({ primaryPicIds: [id, id], primaryPicId: id }),
    ).toHaveLength(1);
  });
});

describe("meeting time window", () => {
  it("accepts an end time after the start time", () => {
    expect(() =>
      assertMeetingWindow(
        new Date("2030-01-01T09:00:00.000Z"),
        new Date("2030-01-01T10:00:00.000Z"),
      ),
    ).not.toThrow();
  });

  it("rejects equal and reversed windows", () => {
    const start = new Date("2030-01-01T09:00:00.000Z");
    expect(() => assertMeetingWindow(start, start)).toThrow(
      "End time must be after start time",
    );
    expect(() =>
      assertMeetingWindow(start, new Date("2030-01-01T08:00:00.000Z")),
    ).toThrow("End time must be after start time");
  });

  it("rejects an invalid date", () => {
    expect(() =>
      assertMeetingWindow(
        new Date("not-a-date"),
        new Date("2030-01-01T10:00:00.000Z"),
      ),
    ).toThrow("Start time is invalid");
  });
});

describe("meeting status", () => {
  const startAt = new Date("2030-01-01T10:00:00.000Z");
  const endAt = new Date("2030-01-01T11:00:00.000Z");

  it("derives Upcoming, Ongoing, and Past from the time window", () => {
    expect(
      getMeetingStatus(
        { startAt, endAt },
        new Date("2030-01-01T09:59:59.000Z"),
      ),
    ).toBe("UPCOMING");
    expect(
      getMeetingStatus(
        { startAt, endAt },
        new Date("2030-01-01T10:00:00.000Z"),
      ),
    ).toBe("ONGOING");
    expect(
      getMeetingStatus(
        { startAt, endAt },
        new Date("2030-01-01T11:00:00.000Z"),
      ),
    ).toBe("PAST");
  });

  it("keeps cancellation explicit and higher priority than time", () => {
    expect(
      getMeetingStatus(
        {
          startAt,
          endAt,
          cancelledAt: new Date("2029-12-01T00:00:00.000Z"),
        },
        new Date("2030-01-01T10:30:00.000Z"),
      ),
    ).toBe("CANCELLED");
    expect(cancelMeetingSchema.parse({ reason: "Schedule changed" })).toEqual({
      reason: "Schedule changed",
    });
  });
});

describe("meeting cancellation eligibility", () => {
  const endAt = new Date("2030-01-01T11:00:00.000Z");

  it("allows cancellation strictly before the persisted end time", () => {
    expect(() =>
      assertMeetingNotEnded({ endAt }, new Date("2030-01-01T10:59:59.999Z")),
    ).not.toThrow();
  });

  it("rejects cancellation at the persisted end time with the API contract", () => {
    const attempt = () => assertMeetingNotEnded({ endAt }, endAt);

    expect(attempt).toThrow(
      "Meeting has already ended and cannot be cancelled.",
    );
    try {
      attempt();
    } catch (error) {
      expect(error).toEqual(
        expect.objectContaining({
          statusCode: 409,
          code: "MEETING_ALREADY_ENDED",
          message: "Meeting has already ended and cannot be cancelled.",
        }),
      );
    }
  });
});
