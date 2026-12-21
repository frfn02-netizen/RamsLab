import { isSafeHttpUrl } from "../../lib/url-security.js";
import {
  buildMeetingReminderDetailUrl,
  escapeHtml,
} from "../meeting-reminders/meeting-reminder.template.js";
import type {
  MeetingInviteCancelKind,
  MeetingInviteSnapshot,
} from "./meeting-invite.types.js";

/** `new`: first invite. `updated`: changed details. `cancelled`: removal. */
export type MeetingInviteEmailKind = "new" | "updated" | "cancelled";

export interface MeetingInviteEmailInput {
  kind: MeetingInviteEmailKind;
  cancelKind?: MeetingInviteCancelKind | null;
  meetingId: string;
  snapshot: MeetingInviteSnapshot;
  recipientName: string;
  timezone: string;
}

export interface MeetingInviteEmail {
  subject: string;
  text: string;
  html: string;
}

const BODY_FONT =
  "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function formatDate(value: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(value);
}

function formatClock(value: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(value);
}

function intro(input: MeetingInviteEmailInput, title: string): string {
  if (input.kind === "new") {
    return `You are invited to the RAMS meeting "${title}". The calendar invite is attached to this email.`;
  }
  if (input.kind === "updated") {
    return `The details of the RAMS meeting "${title}" have changed. The attached invite updates the event already in your calendar.`;
  }
  if (input.cancelKind === "recipient_removed") {
    return `You are no longer on the participant list for the RAMS meeting "${title}". The attached cancellation removes it from your calendar.`;
  }
  return `The RAMS meeting "${title}" has been cancelled. The attached cancellation removes it from your calendar.`;
}

function subjectPrefix(input: MeetingInviteEmailInput): string {
  if (input.kind === "new") return "Invitation";
  if (input.kind === "updated") return "Updated invitation";
  return input.cancelKind === "recipient_removed" ? "Removed" : "Cancelled";
}

export function renderMeetingInviteEmail(
  input: MeetingInviteEmailInput,
): MeetingInviteEmail {
  const { snapshot, timezone } = input;
  const title = snapshot.title.replace(/\s+/g, " ").trim();
  const date = formatDate(snapshot.startAt, timezone);
  const time = `${formatClock(snapshot.startAt, timezone)}-${formatClock(
    snapshot.endAt,
    timezone,
  )}`;
  const when = `${date}, ${time} (${timezone})`;
  const meetingLink =
    snapshot.meetingLink && isSafeHttpUrl(snapshot.meetingLink)
      ? snapshot.meetingLink
      : null;
  const detailUrl =
    input.kind === "cancelled"
      ? null
      : buildMeetingReminderDetailUrl(input.meetingId);
  const organizerName =
    snapshot.organizer?.name?.trim() || snapshot.organizer?.email || null;
  const greeting = `Hi ${input.recipientName.trim() || "there"},`;
  const message = intro(input, title);

  const rows: Array<[string, string]> = [["When", when]];
  if (snapshot.location) rows.push(["Location", snapshot.location]);
  if (meetingLink && input.kind !== "cancelled") {
    rows.push(["Meeting link", meetingLink]);
  }
  if (organizerName) rows.push(["Organizer", organizerName]);

  const subject = `${subjectPrefix(input)}: ${title} - ${date}, ${time}`;

  const text = [
    greeting,
    "",
    message,
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    ...(snapshot.description && input.kind !== "cancelled"
      ? ["", "Agenda:", snapshot.description]
      : []),
    ...(detailUrl ? ["", "View the meeting in RAMS:", detailUrl] : []),
    "",
    "Sent automatically by RAMS Research & Academic Management System. Replies to this address are not read.",
  ].join("\n");

  const rowsHtml = rows
    .map(([label, value]) => {
      const valueHtml =
        label === "Meeting link"
          ? `<a href="${escapeHtml(value)}" style="color:#8B1E24;">${escapeHtml(value)}</a>`
          : escapeHtml(value);
      return `<tr><td valign="top" style="padding:6px 16px 6px 0;${BODY_FONT};font-size:13px;color:#71717A;white-space:nowrap;">${escapeHtml(
        label,
      )}</td><td valign="top" style="padding:6px 0;${BODY_FONT};font-size:14px;color:#18181B;">${valueHtml}</td></tr>`;
    })
    .join("");

  const agendaHtml =
    snapshot.description && input.kind !== "cancelled"
      ? `<p style="margin:20px 0 4px;${BODY_FONT};font-size:13px;color:#71717A;">Agenda</p><p style="margin:0;${BODY_FONT};font-size:14px;line-height:22px;color:#3F3F46;">${escapeHtml(
          snapshot.description.slice(0, 2_000),
        ).replace(/\n/g, "<br>")}</p>`
      : "";

  const linkHtml = detailUrl
    ? `<p style="margin:24px 0 0;"><a href="${escapeHtml(
        detailUrl,
      )}" style="display:inline-block;padding:11px 20px;background-color:#8B1E24;border-radius:8px;${BODY_FONT};font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;">View meeting in RAMS</a></p>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="en">
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(
    subject,
  )}</title></head>
  <body style="margin:0;padding:0;background-color:#F6F5F2;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F6F5F2;">
      <tr><td align="center" style="padding:32px 16px;">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;background-color:#FFFFFF;border:1px solid #E5E2DC;border-radius:12px;">
          <tr><td style="padding:28px 32px;">
            <h1 style="margin:0 0 16px;${BODY_FONT};font-size:22px;line-height:29px;color:#18181B;">${escapeHtml(
              title,
            )}</h1>
            <p style="margin:0;${BODY_FONT};font-size:15px;line-height:24px;color:#3F3F46;">${escapeHtml(
              greeting,
            )}</p>
            <p style="margin:8px 0 20px;${BODY_FONT};font-size:15px;line-height:24px;color:#3F3F46;">${escapeHtml(
              message,
            )}</p>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0">${rowsHtml}</table>
            ${agendaHtml}${linkHtml}
            <p style="margin:28px 0 0;border-top:1px solid #EAE6DF;padding-top:16px;${BODY_FONT};font-size:12px;line-height:19px;color:#71717A;">Sent automatically by RAMS Research &amp; Academic Management System. Replies to this address are not read.</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;

  return { subject, text, html };
}
