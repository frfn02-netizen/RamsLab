import { meetingUsesCalendarInvites } from "../../../config/meeting-invites.js";
import { isMailjetConfigured, sendEmail } from "../../../lib/mailjet.js";
import {
  calendarContentType,
  calendarFilename,
  generateMeetingCalendarIcs,
} from "../../meetings/calendar-ics.js";
import {
  classifyProviderFailure,
  type MeetingReminderChannelAdapter,
  type MeetingReminderMessage,
  type MeetingReminderSendResult,
} from "../meeting-reminder.channel.js";
import { renderMeetingReminderEmail } from "../meeting-reminder.template.js";

export class EmailMeetingReminderChannel implements MeetingReminderChannelAdapter {
  readonly name = "email";

  get isConfigured() {
    return isMailjetConfigured();
  }

  async send(
    message: MeetingReminderMessage,
  ): Promise<MeetingReminderSendResult> {
    const rendered = renderMeetingReminderEmail({
      meeting: message.meeting,
      recipient: message.recipient,
      organizerName: message.organizerName,
      ...(message.primaryPicNames
        ? { primaryPicNames: message.primaryPicNames }
        : {}),
      timezone: message.timezone,
      intervalMinutes: message.intervalMinutes,
    });

    // When the meeting already reached calendars through an emailed invite,
    // a second REQUEST here could bring back an event the recipient declined.
    const attachCalendar = !meetingUsesCalendarInvites(message.meeting);
    const meetingId = message.meeting._id?.toString() ?? "";
    const ics = attachCalendar
      ? generateMeetingCalendarIcs({
          meeting: message.meeting,
          method: "REQUEST",
          organizer: message.organizerEmail
            ? {
                email: message.organizerEmail,
                name: message.organizerName,
              }
            : null,
          attendees: [
            ...(message.attendees ?? []),
            {
              email: message.recipient.email,
              name: message.recipient.displayName,
            },
          ],
        })
      : null;

    const result = await sendEmail({
      to: message.recipient.email,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      ...(ics
        ? {
            attachments: [
              {
                contentType: calendarContentType("REQUEST"),
                filename: calendarFilename(meetingId),
                base64Content: Buffer.from(ics, "utf8").toString("base64"),
              },
            ],
          }
        : {}),
    });

    if (result.sent) {
      return {
        disposition: "accepted",
        provider: result.provider,
        ...(result.providerMessageId
          ? { providerMessageId: result.providerMessageId }
          : {}),
      };
    }

    const reason = result.reason ?? "provider_error";
    return {
      disposition: classifyProviderFailure({
        reason,
        httpStatus: result.httpStatus,
      }),
      provider: result.provider,
      ...(result.httpStatus !== undefined
        ? { httpStatus: result.httpStatus }
        : {}),
      reason,
    };
  }
}
