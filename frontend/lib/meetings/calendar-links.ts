import type { Meeting } from "@/types/meetings";
import { safeMeetingUrl } from "./mode";

type CalendarLinkMeeting = Pick<
  Meeting,
  "title" | "description" | "mode" | "location" | "meetingLink" | "startAt" | "endAt"
>;

function pad(value: number) {
  return String(value).padStart(2, "0");
}

export function formatCalendarUtc(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(
    date.getUTCDate(),
  )}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(
    date.getUTCSeconds(),
  )}Z`;
}

function calendarLocationFor(meeting: CalendarLinkMeeting): string {
  const safeLink = safeMeetingUrl(meeting.meetingLink);
  if (meeting.mode === "ONLINE" && safeLink) return safeLink;
  return meeting.location?.trim() || safeLink || "";
}

function calendarDetailsFor(meeting: CalendarLinkMeeting): string {
  const parts: string[] = [];
  const description = meeting.description?.trim();
  if (description) parts.push(description);
  const safeLink = safeMeetingUrl(meeting.meetingLink);
  if (safeLink && !description.includes(safeLink)) parts.push(safeLink);
  return parts.join("\n\n");
}

export function buildGoogleCalendarUrl(
  meeting: CalendarLinkMeeting,
  userEmail?: string | null,
): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: meeting.title,
    dates: `${formatCalendarUtc(meeting.startAt)}/${formatCalendarUtc(
      meeting.endAt,
    )}`,
  });
  const details = calendarDetailsFor(meeting);
  const location = calendarLocationFor(meeting);
  if (details) params.set("details", details);
  if (location) params.set("location", location);
  const baseUrl = `https://calendar.google.com/calendar/render?${params.toString()}`;
  const gmailAddress = userEmail?.trim();
  return gmailAddress?.toLowerCase().endsWith("@gmail.com")
    ? `${baseUrl}&authuser=${encodeURIComponent(gmailAddress)}`
    : baseUrl;
}

export type OutlookAccountType = "work" | "personal";

const OUTLOOK_CALENDAR_ORIGINS: Record<OutlookAccountType, string> = {
  work: "https://outlook.office.com",
  personal: "https://outlook.live.com",
};

export function buildOutlookCalendarUrl(
  meeting: CalendarLinkMeeting,
  accountType: OutlookAccountType = "work",
): string {
  const params = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: meeting.title,
    startdt: meeting.startAt,
    enddt: meeting.endAt,
  });
  const body = calendarDetailsFor(meeting);
  const location = calendarLocationFor(meeting);
  if (body) params.set("body", body);
  if (location) params.set("location", location);
  return `${OUTLOOK_CALENDAR_ORIGINS[accountType]}/calendar/0/deeplink/compose?${params.toString()}`;
}
