import type { MeetingCalendarEvent } from "@/types/meetings";

function startTime(meeting: MeetingCalendarEvent) {
  return new Date(meeting.startAt).getTime();
}

function endTime(meeting: MeetingCalendarEvent) {
  return new Date(meeting.endAt).getTime();
}

/**
 * A meeting is actionable while it has not ended yet and the viewer can open
 * its details. Cancelled meetings never qualify, even if their times still
 * overlap "now".
 */
export function isActionableMeeting(
  meeting: MeetingCalendarEvent,
  nowMs: number,
): boolean {
  if (meeting.status === "CANCELLED") return false;
  if (meeting.canViewDetails === false) return false;
  return endTime(meeting) > nowMs;
}

/**
 * Picks the nearest actionable meetings relative to `nowMs`, at most `limit`.
 *
 * Ordering rules, in order:
 * 1. in-progress meetings (`startAt <= now < endAt`), earliest start first;
 * 2. then meetings that have not started yet, earliest start first.
 *
 * The selection is time-based, so it never depends on the calendar month the
 * user happens to be browsing.
 */
export function selectUpcomingMeetings(
  meetings: readonly MeetingCalendarEvent[],
  nowMs: number,
  limit = 3,
): MeetingCalendarEvent[] {
  if (limit <= 0) return [];

  const ongoing: MeetingCalendarEvent[] = [];
  const upcoming: MeetingCalendarEvent[] = [];

  for (const meeting of meetings) {
    if (!isActionableMeeting(meeting, nowMs)) continue;
    if (startTime(meeting) <= nowMs) ongoing.push(meeting);
    else upcoming.push(meeting);
  }

  const byStart = (a: MeetingCalendarEvent, b: MeetingCalendarEvent) =>
    startTime(a) - startTime(b);

  ongoing.sort(byStart);
  upcoming.sort(byStart);

  return [...ongoing, ...upcoming].slice(0, limit);
}

/**
 * Convenience wrapper for callers that only need the single nearest meeting.
 */
export function selectNextMeeting(
  meetings: readonly MeetingCalendarEvent[],
  nowMs: number,
): MeetingCalendarEvent | null {
  return selectUpcomingMeetings(meetings, nowMs, 1)[0] ?? null;
}
