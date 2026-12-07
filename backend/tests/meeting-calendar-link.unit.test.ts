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

import { getMeetingCalendar } from "../src/modules/meetings/meeting.service.js";

const ACTOR: JwtPayload = {
  userId: "00000000000000000000a002",
  role: "DOSEN",
  tokenVersion: 0,
};

function meetingFixture(overrides: Partial<Meeting>): Meeting {
  return {
    _id: new ObjectId("00000000000000000000b001"),
    title: "Online sync",
    description: "",
    mode: "ONLINE",
    location: null,
    startAt: new Date("2031-03-04T02:00:00.000Z"),
    endAt: new Date("2031-03-04T03:00:00.000Z"),
    createdBy: new ObjectId(ACTOR.userId),
    participantIds: [],
    meetingLink: null,
    createdAt: new Date("2031-01-01T00:00:00.000Z"),
    updatedAt: new Date("2031-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  usersRepository.findUsersByIds.mockResolvedValue([]);
});

describe("meeting calendar serialization", () => {
  it("exposes the online meeting link to the workspace calendar", async () => {
    meetingsRepository.findMeetingsForCalendar.mockResolvedValue([
      meetingFixture({
        meetingLink: "https://meet.google.com/abc-defg-hij",
      }),
      meetingFixture({
        _id: new ObjectId("00000000000000000000b002"),
        title: "Offline sync",
        mode: "OFFLINE",
        meetingLink: "   ",
      }),
    ]);

    const items = await getMeetingCalendar(ACTOR, {});

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      title: "Online sync",
      mode: "ONLINE",
      meetingLink: "https://meet.google.com/abc-defg-hij",
    });
    expect(items[1]).toMatchObject({
      title: "Offline sync",
      mode: "OFFLINE",
      meetingLink: null,
    });
  });
});
