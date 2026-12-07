import { ObjectId } from "mongodb";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { JwtPayload } from "../src/modules/auth/auth.types.js";
import type { Meeting } from "../src/modules/meetings/meeting.types.js";

const meetingsRepository = vi.hoisted(() => ({
  cancelMeeting: vi.fn(),
  createMeeting: vi.fn(),
  createMeetingSeries: vi.fn(),
  deleteMeeting: vi.fn(),
  deleteMeetingsByRecurrenceGroup: vi.fn(),
  findMeetingById: vi.fn(),
  findMeetingsForAgenda: vi.fn(),
  findMeetingsForCalendar: vi.fn(),
  findMeetingsForUser: vi.fn(),
  findOverlappingMeetings: vi.fn(),
  updateMeeting: vi.fn(),
}));

const usersRepository = vi.hoisted(() => ({
  findActiveInternalEmailContacts: vi.fn(),
  findUsersByIds: vi.fn(),
}));

vi.mock("../src/modules/meetings/meeting.repository.js", async () => {
  const { ObjectId: MongoObjectId } = await import("mongodb");
  return {
    ...meetingsRepository,
    toObjectId: (value: string) =>
      MongoObjectId.isValid(value) ? new MongoObjectId(value) : null,
  };
});

vi.mock("../src/modules/users/user.repository.js", () => usersRepository);

import { checkConflicts } from "../src/modules/meetings/meeting.service.js";

const CREATOR_ID = "00000000000000000000a002";
const PIC_ID = "00000000000000000000a001";

const ACTOR: JwtPayload = {
  userId: CREATOR_ID,
  role: "DOSEN",
  tokenVersion: 0,
};

function meetingFixture(overrides: {
  id: string;
  title: string;
  startAt: string;
  endAt: string;
}): Meeting {
  return {
    _id: new ObjectId(overrides.id),
    title: overrides.title,
    description: "",
    startAt: new Date(overrides.startAt),
    endAt: new Date(overrides.endAt),
    createdBy: new ObjectId(CREATOR_ID),
    participantIds: [],
    meetingLink: null,
    createdAt: new Date("2031-01-01T00:00:00.000Z"),
    updatedAt: new Date("2031-01-01T00:00:00.000Z"),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  usersRepository.findUsersByIds.mockImplementation(
    async (ids: ObjectId[]) =>
      ids.map((id) => ({
        _id: id,
        email: `${id.toString()}@example.com`,
        role: "DOSEN",
        isActive: true,
      })),
  );
  meetingsRepository.findOverlappingMeetings.mockResolvedValue([]);
});

describe("recurring meeting conflict detection", () => {
  it("checks every occurrence of a weekly series, not only the first one", async () => {
    // 09:00-10:00 Asia/Jakarta every Wednesday in March 2031.
    const collidingOccurrence = meetingFixture({
      id: "00000000000000000000b001",
      title: "Occurs only on the third week",
      startAt: "2031-03-18T02:30:00.000Z",
      endAt: "2031-03-18T03:30:00.000Z",
    });
    const betweenOccurrences = meetingFixture({
      id: "00000000000000000000b002",
      title: "Falls in the gap between occurrences",
      startAt: "2031-03-16T02:30:00.000Z",
      endAt: "2031-03-16T03:30:00.000Z",
    });
    meetingsRepository.findOverlappingMeetings.mockResolvedValue([
      betweenOccurrences,
      collidingOccurrence,
    ]);

    const conflicts = await checkConflicts(
      {
        startAt: new Date("2031-03-04T02:00:00.000Z"),
        endAt: new Date("2031-03-04T03:00:00.000Z"),
        picIds: [PIC_ID],
        participantIds: [],
        recurrence: { frequency: "WEEKLY", until: "2031-03-25" },
      },
      ACTOR,
    );

    expect(meetingsRepository.findOverlappingMeetings).toHaveBeenCalledTimes(1);
    const [options] = meetingsRepository.findOverlappingMeetings.mock.calls[0]!;
    expect(options.startAt).toEqual(new Date("2031-03-04T02:00:00.000Z"));
    expect(options.endAt).toEqual(new Date("2031-03-25T03:00:00.000Z"));
    expect(options.userIds.map((id: ObjectId) => id.toString())).toEqual(
      expect.arrayContaining([CREATOR_ID, PIC_ID]),
    );

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      busy: false,
      _id: "00000000000000000000b001",
      title: "Occurs only on the third week",
      startAt: "2031-03-18T02:30:00.000Z",
      endAt: "2031-03-18T03:30:00.000Z",
    });
  });

  it("keeps the single-window query for a standalone meeting", async () => {
    await checkConflicts(
      {
        startAt: new Date("2031-03-04T02:00:00.000Z"),
        endAt: new Date("2031-03-04T03:00:00.000Z"),
        picIds: [PIC_ID],
        participantIds: [],
      },
      ACTOR,
    );

    expect(meetingsRepository.findOverlappingMeetings).toHaveBeenCalledTimes(1);
    const [options] = meetingsRepository.findOverlappingMeetings.mock.calls[0]!;
    expect(options.startAt).toEqual(new Date("2031-03-04T02:00:00.000Z"));
    expect(options.endAt).toEqual(new Date("2031-03-04T03:00:00.000Z"));
  });
});
