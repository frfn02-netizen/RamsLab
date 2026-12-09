import { describe, expect, it } from "vitest";

import { meetingToCalendarEvent } from "@/lib/meetings/calendar-event";
import type { Meeting } from "@/types/meetings";

const BASE: Meeting = {
  _id: "m1",
  title: "Weekly sync",
  description: "",
  clientName: null,
  mode: "OFFLINE",
  location: "Room 1",
  startAt: "2031-03-01T09:00:00.000Z",
  endAt: "2031-03-01T10:00:00.000Z",
  createdBy: { id: "user-1", email: "organizer@example.com", role: "DOSEN" },
  participants: [],
  participantIds: [],
  meetingLink: null,
  createdAt: "2031-02-01T00:00:00.000Z",
  updatedAt: "2031-02-01T00:00:00.000Z",
  canEdit: true,
};

describe("meetingToCalendarEvent primary PICs", () => {
  it("carries every primary PIC name from the hydrated list", () => {
    const event = meetingToCalendarEvent({
      ...BASE,
      primaryPicIds: ["user-2", "user-3"],
      primaryPics: [
        {
          id: "user-2",
          displayName: "Dr. Other",
          fullName: "Dr. Other",
          email: "other@example.com",
          role: "DOSEN",
        },
        {
          id: "user-3",
          displayName: "Dr. Third",
          fullName: "Dr. Third",
          email: "third@example.com",
          role: "DOSEN",
        },
      ],
    });

    expect(event.primaryPicName).toBe("Dr. Other");
    expect(event.primaryPicNames).toEqual(["Dr. Other", "Dr. Third"]);
    expect(event.primaryPics?.map((pic) => pic.fullName)).toEqual([
      "Dr. Other",
      "Dr. Third",
    ]);
  });

  it("normalizes a legacy single primaryPicId through the PIC list", () => {
    const event = meetingToCalendarEvent({
      ...BASE,
      primaryPicId: "user-2",
      pics: [
        {
          id: "user-2",
          displayName: "Dr. Other",
          fullName: "Dr. Other",
          email: "other@example.com",
          role: "DOSEN",
        },
      ],
    });

    expect(event.primaryPicNames).toEqual(["Dr. Other"]);
  });

  it("omits PIC fields when the meeting has no primary PIC", () => {
    const event = meetingToCalendarEvent(BASE);

    expect(event).not.toHaveProperty("primaryPicName");
    expect(event).not.toHaveProperty("primaryPicNames");
    expect(event).not.toHaveProperty("primaryPics");
  });
});
