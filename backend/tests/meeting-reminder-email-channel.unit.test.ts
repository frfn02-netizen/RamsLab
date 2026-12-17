import { ObjectId } from "mongodb";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mailjet = vi.hoisted(() => ({
  isMailjetConfigured: vi.fn(() => true),
  sendEmail: vi.fn(),
}));

vi.mock("../src/lib/mailjet.js", () => mailjet);

import { EmailMeetingReminderChannel } from "../src/modules/meeting-reminders/channels/email.js";
import type { Meeting } from "../src/modules/meetings/meeting.types.js";

describe("email meeting reminder channel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mailjet.isMailjetConfigured.mockReturnValue(true);
    mailjet.sendEmail.mockResolvedValue({
      sent: true,
      status: "accepted",
      provider: "mailjet",
      providerMessageId: "message-1",
    });
  });

  it("attaches a REQUEST .ics invite to the reminder email", async () => {
    const meetingId = new ObjectId("0000000000000000000000d9");
    const meeting = {
      _id: meetingId,
      title: "Reminder sync",
      description: "Agenda, item; one",
      mode: "ONLINE",
      location: null,
      meetingLink: "https://meet.example.com/reminder",
      startAt: new Date("2031-03-04T02:00:00.000Z"),
      endAt: new Date("2031-03-04T03:00:00.000Z"),
      createdBy: new ObjectId("0000000000000000000000d1"),
      participantIds: [new ObjectId("0000000000000000000000d2")],
      calendarSequence: 1,
    } as Meeting;

    const channel = new EmailMeetingReminderChannel();
    const result = await channel.send({
      meeting,
      recipient: {
        userId: "0000000000000000000000d2",
        email: "participant@rams.test",
        displayName: "Participant",
        role: "DOSEN",
      },
      organizerName: "Organizer",
      organizerEmail: "organizer@rams.test",
      attendees: [{ email: "participant@rams.test", name: "Participant" }],
      timezone: "Asia/Jakarta",
      intervalMinutes: 1440,
    });

    expect(result).toEqual({
      disposition: "accepted",
      provider: "mailjet",
      providerMessageId: "message-1",
    });
    expect(mailjet.sendEmail).toHaveBeenCalledTimes(1);
    const message = mailjet.sendEmail.mock.calls[0]![0];
    expect(message).toMatchObject({
      to: "participant@rams.test",
      subject: expect.stringContaining("Reminder sync"),
    });
    expect(message.attachments).toHaveLength(1);
    expect(message.attachments[0]).toMatchObject({
      contentType: "text/calendar; charset=utf-8; method=REQUEST",
      filename: `rams-meeting-${meetingId.toString()}.ics`,
    });

    const ics = Buffer.from(
      message.attachments[0].base64Content,
      "base64",
    ).toString("utf8");
    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("METHOD:REQUEST\r\n");
    expect(ics).toContain(`UID:meeting-${meetingId.toString()}@rams.co.id\r\n`);
    expect(ics).toContain("SEQUENCE:1\r\n");
    expect(ics).toContain("DTSTART:20310304T020000Z\r\n");
    expect(ics).toContain("DTEND:20310304T030000Z\r\n");
    expect(ics).toContain("SUMMARY:Reminder sync\r\n");
    expect(ics).toContain(
      'ORGANIZER;CN="Organizer":mailto:organizer@rams.test\r\n',
    );
    expect(ics).toContain("mailto:participant@rams.test\r\n");
  });
});
