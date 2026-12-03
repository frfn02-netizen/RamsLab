import { describe, expect, it } from "vitest";
import { ObjectId } from "mongodb";

import { meetingReminderUserIds, resolveEligibleReminderRecipient } from "../src/modules/meeting-reminders/meeting-reminder.recipients.js";

describe("meeting reminder ownership", () => {
  it("uses createdBy as the owner recipient source", () => {
    const creator = new ObjectId("00000000000000000000a001");
    const participant = new ObjectId("00000000000000000000a002");

    expect(
      meetingReminderUserIds({
        _id: new ObjectId("00000000000000000000a003"),
        createdBy: creator,
        participantIds: [participant],
      }),
    ).toEqual([creator, participant]);
  });
});

describe("manual internal reminder recipients", () => {
  it("accepts a listed manual participant email and rejects an unlisted one", async () => {
    const meeting = {
      _id: new ObjectId("00000000000000000000a003"),
      createdBy: new ObjectId("00000000000000000000a001"),
      participantIds: [],
      manualInternalParticipants: ["Guest@Rams.Test"],
    };

    await expect(
      resolveEligibleReminderRecipient(meeting, "email:guest@rams.test"),
    ).resolves.toEqual({
      userId: "email:guest@rams.test",
      email: "guest@rams.test",
      displayName: "guest@rams.test",
      role: "DOSEN",
    });

    await expect(
      resolveEligibleReminderRecipient(meeting, "email:other@rams.test"),
    ).resolves.toBeNull();
  });
});
