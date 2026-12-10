import {
  getFrontendBasePath,
  getPrimaryFrontendOrigin,
} from "../../config/security.js";
import { isSafeHttpUrl } from "../../lib/url-security.js";
import type { Meeting } from "../meetings/meeting.types.js";
import type { MeetingReminderRecipient } from "./meeting-reminder.types.js";

type ReminderMeeting = Pick<
  Meeting,
  | "_id"
  | "title"
  | "description"
  | "startAt"
  | "endAt"
  | "location"
  | "meetingLink"
>;

export interface MeetingReminderEmailInput {
  meeting: ReminderMeeting;
  recipient: MeetingReminderRecipient;
  organizerName: string;
  primaryPicNames?: string[];
  timezone: string;
  intervalMinutes: number;
}

export interface MeetingReminderEmail {
  subject: string;
  text: string;
  html: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatReminderDate(value: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(value);
}

function formatReminderClock(value: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(value);
}

export function formatReminderDateTime(value: Date, timezone: string): string {
  return `${formatReminderDate(value, timezone)}, ${formatReminderClock(
    value,
    timezone,
  )} (${timezone})`;
}

export function formatReminderLeadTime(intervalMinutes: number): string {
  if (intervalMinutes >= 1440 && intervalMinutes % 1440 === 0) {
    const days = intervalMinutes / 1440;
    return days === 1 ? "in 24 hours" : `in ${days} days`;
  }

  if (intervalMinutes >= 60 && intervalMinutes % 60 === 0) {
    const hours = intervalMinutes / 60;
    return hours === 1 ? "in 1 hour" : `in ${hours} hours`;
  }

  if (intervalMinutes > 0) {
    return `in ${intervalMinutes} minute${intervalMinutes === 1 ? "" : "s"}`;
  }

  return "soon";
}

function formatDuration(startAt: Date, endAt: Date): string {
  const totalMinutes = Math.max(
    1,
    Math.round((endAt.getTime() - startAt.getTime()) / 60_000),
  );
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  if (minutes === 0) return `${hours} hour${hours === 1 ? "" : "s"}`;
  return `${hours} hour${hours === 1 ? "" : "s"} ${minutes} minute${
    minutes === 1 ? "" : "s"
  }`;
}

export function buildMeetingReminderDetailUrl(
  meetingId: string,
): string | null {
  const url = `${getPrimaryFrontendOrigin()}${getFrontendBasePath()}/meetings/${encodeURIComponent(
    meetingId,
  )}`;
  return isSafeHttpUrl(url) ? url : null;
}

function safeMeetingLink(value: string | null): string | null {
  return value && isSafeHttpUrl(value) ? value : null;
}

const BODY_FONT =
  "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const HEADING_FONT =
  "font-family:Georgia,'Times New Roman',Times,serif";

interface DetailRow {
  label: string;
  valueHtml: string;
  valueText: string;
}

function detailRow(label: string, valueHtml: string, valueText: string) {
  return { label, valueHtml, valueText };
}

function detailRows(input: {
  date: string;
  timeRange: string;
  timezone: string;
  duration: string;
  location: string | null;
  meetingLink: string | null;
  primaryPicLabel: string;
  organizerName: string;
}): DetailRow[] {
  const rows: DetailRow[] = [
    detailRow(
      "When",
      `${escapeHtml(input.date)}, ${escapeHtml(input.timeRange)} <span style="color:#71717A">(${escapeHtml(
        input.timezone,
      )})</span>`,
      `${input.date}, ${input.timeRange} (${input.timezone})`,
    ),
    detailRow("Duration", escapeHtml(input.duration), input.duration),
  ];

  if (input.location || input.meetingLink) {
    const htmlParts: string[] = [];
    const textParts: string[] = [];
    if (input.location) {
      htmlParts.push(escapeHtml(input.location));
      textParts.push(input.location);
    }
    if (input.meetingLink) {
      const link = escapeHtml(input.meetingLink);
      htmlParts.push(
        `<a href="${link}" target="_blank" rel="noopener noreferrer" style="color:#8B1E24;text-decoration:underline;">${link}</a>`,
      );
      textParts.push(input.meetingLink);
    }
    rows.push(
      detailRow(
        "Format / Location",
        htmlParts.join('<br style="line-height:20px;">'),
        textParts.join("\n"),
      ),
    );
  }

  if (input.primaryPicLabel) {
    rows.push(
      detailRow(
        "Primary PIC",
        escapeHtml(input.primaryPicLabel),
        input.primaryPicLabel,
      ),
    );
  }

  rows.push(
    detailRow(
      "Organizer",
      escapeHtml(input.organizerName),
      input.organizerName,
    ),
  );

  return rows;
}

export function renderMeetingReminderEmail(
  input: MeetingReminderEmailInput,
): MeetingReminderEmail {
  const { meeting, recipient, organizerName, timezone, intervalMinutes } =
    input;
  const primaryPicNames = (input.primaryPicNames ?? [])
    .map((name) => name.trim())
    .filter(Boolean);
  const primaryPicLabel = primaryPicNames.join(", ");
  const recipientName = recipient.displayName?.trim() || recipient.email;
  const date = formatReminderDate(meeting.startAt, timezone);
  const timeRange = `${formatReminderClock(
    meeting.startAt,
    timezone,
  )}\u2013${formatReminderClock(meeting.endAt, timezone)}`;
  const dateTime = `${date}, ${timeRange} (${timezone})`;
  const duration = formatDuration(meeting.startAt, meeting.endAt);
  const leadTime = formatReminderLeadTime(intervalMinutes);
  const leadBadge = `Starts ${leadTime}`;
  const meetingLink = safeMeetingLink(meeting.meetingLink);
  const detailUrl = meeting._id
    ? buildMeetingReminderDetailUrl(meeting._id.toString())
    : null;
  const ctaUrl = detailUrl ?? meetingLink;
  const fallbackUrl =
    meetingLink && meetingLink !== ctaUrl ? meetingLink : ctaUrl;
  const description = meeting.description?.trim().slice(0, 2_000) ?? "";
  const location = meeting.location?.trim() || null;
  const title = meeting.title.trim().replace(/\s+/g, " ");

  const subject = `Reminder: ${title} ${leadTime} - ${dateTime}`;

  const rows = detailRows({
    date,
    timeRange,
    timezone,
    duration,
    location,
    meetingLink,
    primaryPicLabel,
    organizerName,
  });

  const textLines = [
    `Hi ${recipientName},`,
    "",
    `This is a reminder for the RAMS meeting "${title}". It starts ${leadTime}.`,
    "",
    "Meeting details",
    ...rows.map((row) => `${row.label}: ${row.valueText}`),
    ...(description ? ["", "Details:", description] : []),
    ...(detailUrl
      ? ["", "View the meeting in RAMS:", detailUrl]
      : meetingLink
        ? ["", "Join the online meeting:", meetingLink]
        : []),
    "",
    "If you are no longer able to attend, contact the organizer.",
    "",
    "\u2014",
    "RAMS Research & Academic Management System",
    "This is an automated reminder. Please do not reply to this email.",
  ];

  const detailHtmlRows = rows
    .map(
      (row) => `
                <tr>
                  <td width="124" valign="top" style="padding:7px 14px 7px 0;${BODY_FONT};font-size:11px;line-height:18px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#71717A;">${escapeHtml(
                    row.label,
                  )}</td>
                  <td valign="top" style="padding:7px 0;${BODY_FONT};font-size:14px;line-height:21px;color:#18181B;">${row.valueHtml}</td>
                </tr>`,
    )
    .join("");

  const descriptionHtml = description
    ? `
            <tr>
              <td style="padding:24px 32px 0;">
                <p style="margin:0 0 6px;${BODY_FONT};font-size:11px;line-height:18px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#71717A;">Details</p>
                <p style="margin:0;${BODY_FONT};font-size:14px;line-height:22px;color:#3F3F46;">${escapeHtml(
                  description,
                ).replace(/\n/g, "<br>")}</p>
              </td>
            </tr>`
    : "";

  const ctaHtml = ctaUrl
    ? `
            <tr>
              <td style="padding:26px 32px 0;" align="left">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td bgcolor="#8B1E24" style="border-radius:8px;">
                      <a href="${escapeHtml(
                        ctaUrl,
                      )}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 24px;${BODY_FONT};font-size:14px;line-height:18px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:8px;">View Meeting in RAMS</a>
                    </td>
                  </tr>
                </table>
                <p style="margin:10px 0 0;${BODY_FONT};font-size:12px;line-height:18px;color:#71717A;">
                  Or open this link:
                  <a href="${escapeHtml(
                    fallbackUrl ?? ctaUrl,
                  )}" target="_blank" rel="noopener noreferrer" style="color:#8B1E24;text-decoration:underline;word-break:break-all;">${escapeHtml(
                    fallbackUrl ?? ctaUrl,
                  )}</a>
                </p>
              </td>
            </tr>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="x-apple-disable-message-reformatting">
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F6F5F2;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">Meeting reminder: ${escapeHtml(
      title,
    )}, ${escapeHtml(leadBadge)}.</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F6F5F2" style="background-color:#F6F5F2;">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;background-color:#FFFFFF;border:1px solid #E5E2DC;border-radius:12px;border-collapse:separate;overflow:hidden;">
            <tr>
              <td height="6" bgcolor="#8B1E24" style="height:6px;line-height:6px;font-size:0;background-color:#8B1E24;">&nbsp;</td>
            </tr>
            <tr>
              <td style="padding:30px 32px 0;">
                <p style="margin:0 0 14px;${BODY_FONT};font-size:11px;line-height:16px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:#8B1E24;">RAMS Research Lab &bull; Meeting Reminder</p>
                <h1 style="margin:0;${HEADING_FONT};font-size:26px;line-height:33px;font-weight:700;color:#18181B;">${escapeHtml(
                  title,
                )}</h1>
                <p style="margin:16px 0 0;">
                  <span style="display:inline-block;padding:6px 12px;background-color:#FBE9EA;border:1px solid #F2CDD0;border-radius:999px;${BODY_FONT};font-size:12px;line-height:16px;font-weight:700;color:#8B1E24;">${escapeHtml(
                    leadBadge,
                  )}</span>
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:22px 32px 0;">
                <p style="margin:0;${BODY_FONT};font-size:15px;line-height:24px;color:#3F3F46;">Hi ${escapeHtml(
                  recipientName,
                )},</p>
                <p style="margin:8px 0 0;${BODY_FONT};font-size:15px;line-height:24px;color:#3F3F46;">This is a reminder for the RAMS meeting <strong style="color:#18181B;">${escapeHtml(
                  title,
                )}</strong>. It starts ${escapeHtml(leadTime)}.</p>
              </td>
            </tr>
            <tr>
              <td style="padding:22px 32px 0;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FAF9F6" style="background-color:#FAF9F6;border:1px solid #EAE6DF;border-radius:10px;">
                  <tr>
                    <td style="padding:16px 20px;">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        ${detailHtmlRows}
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>${descriptionHtml}${ctaHtml}
            <tr>
              <td style="padding:28px 32px 30px;">
                <p style="margin:0;border-top:1px solid #EAE6DF;padding-top:18px;${BODY_FONT};font-size:12px;line-height:19px;color:#71717A;">Automated delivery from RAMS Research &amp; Academic Management System.</p>
                <p style="margin:6px 0 0;${BODY_FONT};font-size:12px;line-height:19px;color:#71717A;">If you are unable to attend, please contact the organizer directly.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return {
    subject,
    text: textLines.join("\n"),
    html,
  };
}
