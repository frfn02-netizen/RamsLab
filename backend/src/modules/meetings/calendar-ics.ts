import type { MeetingMode } from "./meeting.types.js";

export type CalendarMethod = "REQUEST" | "CANCEL";

export interface CalendarIcsPerson {
  email: string;
  name?: string | null;
}

export interface CalendarIcsMeeting {
  _id?: string | { toString(): string } | null;
  title: string;
  description?: string | null;
  mode?: MeetingMode | null;
  location?: string | null;
  meetingLink?: string | null;
  startAt: Date;
  endAt: Date;
  cancelledAt?: Date | null;
  cancellationReason?: string | null;
  calendarSequence?: number | null;
}

export interface GenerateMeetingCalendarIcsInput {
  meeting: CalendarIcsMeeting;
  organizer?: CalendarIcsPerson | null;
  attendees?: CalendarIcsPerson[] | null;
  method?: CalendarMethod;
  now?: Date;
}

const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const CALENDAR_DOMAIN = "rams.co.id";

function meetingIdOf(meeting: CalendarIcsMeeting): string {
  const value = meeting._id;
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  return value.toString();
}

function pad(value: number, width = 2) {
  return String(value).padStart(width, "0");
}

export function escapeIcsText(value: string): string {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function escapeIcsParameter(value: string): string {
  const cleaned = String(value ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .trim();
  return cleaned ? `"${cleaned}"` : "";
}

export function formatIcsUtc(date: Date): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new Error("A valid date is required for calendar formatting");
  }
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(
    date.getUTCDate(),
  )}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(
    date.getUTCSeconds(),
  )}Z`;
}

export function meetingCalendarUid(meetingId: string): string {
  return `meeting-${meetingId}@${CALENDAR_DOMAIN}`;
}

export function calendarMethodFor(
  meeting: Pick<CalendarIcsMeeting, "cancelledAt">,
): CalendarMethod {
  return meeting.cancelledAt ? "CANCEL" : "REQUEST";
}

export function calendarContentType(method: CalendarMethod): string {
  return `text/calendar; charset=utf-8; method=${method}`;
}

export function calendarFilename(meetingId: string): string {
  return `rams-meeting-${meetingId}.ics`;
}

function validEmail(value: string | undefined | null): string | null {
  const email = value?.trim();
  if (!email || !EMAIL_PATTERN.test(email)) return null;
  return email;
}

function personLine(
  property: "ORGANIZER" | "ATTENDEE",
  person: CalendarIcsPerson,
  organizerEmail?: string,
): string | null {
  const email = validEmail(person.email);
  if (!email) return null;
  if (
    property === "ATTENDEE" &&
    organizerEmail &&
    email.toLowerCase() === organizerEmail.toLowerCase()
  ) {
    return null;
  }

  const name = person.name?.trim();
  const parameters: string[] = [];
  if (name) {
    const escapedName = escapeIcsParameter(name);
    if (escapedName) parameters.push(`CN=${escapedName}`);
  }
  if (property === "ATTENDEE") {
    parameters.push("ROLE=REQ-PARTICIPANT", "PARTSTAT=NEEDS-ACTION");
  }

  const head = parameters.length
    ? `${property};${parameters.join(";")}`
    : property;
  return `${head}:mailto:${email}`;
}

/**
 * LOCATION is only the physical venue. Calendar apps treat any LOCATION as a
 * place (Gmail adds a "Directions" button), so an online meeting has none and
 * its link goes in the description instead.
 */
function calendarLocation(meeting: CalendarIcsMeeting): string | null {
  if (meeting.mode === "ONLINE") return null;
  return meeting.location?.trim() || null;
}

/** The meeting link, for every meeting that is not held in person only. */
function calendarMeetingLink(meeting: CalendarIcsMeeting): string | null {
  if (meeting.mode === "OFFLINE") return null;
  return meeting.meetingLink?.trim() || null;
}

function calendarDescription(
  meeting: CalendarIcsMeeting,
  method: CalendarMethod,
): string {
  const text =
    meeting.description?.trim() ||
    (method === "CANCEL" ? meeting.cancellationReason?.trim() || "" : "");
  const link = method === "CANCEL" ? null : calendarMeetingLink(meeting);
  if (!link || text.includes(link)) return text;
  const joinLine = `Meeting link: ${link}`;
  return text ? `${text}\n\n${joinLine}` : joinLine;
}

export function generateMeetingCalendarIcs(
  input: GenerateMeetingCalendarIcsInput,
): string {
  const { meeting } = input;
  const method = input.method ?? calendarMethodFor(meeting);
  const id = meetingIdOf(meeting);
  if (!id) throw new Error("Meeting id is required to build a calendar invite");

  const now = input.now ?? new Date();
  const organizerEmail = validEmail(input.organizer?.email) ?? undefined;
  const organizerLine = input.organizer
    ? personLine("ORGANIZER", input.organizer)
    : null;

  const attendeeLines: string[] = [];
  const seenAttendees = new Set<string>();
  for (const attendee of input.attendees ?? []) {
    const email = validEmail(attendee.email);
    if (!email) continue;
    const key = email.toLowerCase();
    if (seenAttendees.has(key)) continue;
    seenAttendees.add(key);
    const line = personLine("ATTENDEE", attendee, organizerEmail);
    if (line) attendeeLines.push(line);
  }

  const location = calendarLocation(meeting);
  const meetingLink =
    method === "CANCEL" ? null : calendarMeetingLink(meeting);
  const description = calendarDescription(meeting, method);

  const lines = [
    "BEGIN:VCALENDAR",
    "PRODID:-//RAMS Platform//Meeting Calendar//EN",
    "VERSION:2.0",
    "CALSCALE:GREGORIAN",
    `METHOD:${method}`,
    "BEGIN:VEVENT",
    `UID:${meetingCalendarUid(id)}`,
    `DTSTAMP:${formatIcsUtc(now)}`,
    `DTSTART:${formatIcsUtc(meeting.startAt)}`,
    `DTEND:${formatIcsUtc(meeting.endAt)}`,
    `SEQUENCE:${Math.max(0, Math.trunc(meeting.calendarSequence ?? 0))}`,
    `SUMMARY:${escapeIcsText(meeting.title)}`,
  ];

  if (description) lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
  if (location) lines.push(`LOCATION:${escapeIcsText(location)}`);
  if (meetingLink && /^https?:\/\/\S+$/i.test(meetingLink)) {
    lines.push(`URL:${meetingLink}`);
  }
  if (organizerLine) lines.push(organizerLine);
  lines.push(...attendeeLines, "END:VEVENT", "END:VCALENDAR");

  return `${lines.join("\r\n")}\r\n`;
}
