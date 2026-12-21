import type { Meeting } from "../modules/meetings/meeting.types.js";
import { env } from "./env.js";

/**
 * Calendar invites are off unless MEETING_CALENDAR_INVITES_ENABLED=true, so a
 * deployment opts in explicitly.
 */
export function isMeetingCalendarInvitesEnabled(): boolean {
  return env.MEETING_CALENDAR_INVITES_ENABLED === "true";
}

/**
 * Whether this meeting reaches calendars through emailed invites. Recurring
 * series are not covered yet, so they, and every meeting while invites are
 * off, keep the .ics attached to reminder emails instead.
 */
export function meetingUsesCalendarInvites(
  meeting: Pick<Meeting, "recurrenceGroupId">,
): boolean {
  return isMeetingCalendarInvitesEnabled() && !meeting.recurrenceGroupId;
}
