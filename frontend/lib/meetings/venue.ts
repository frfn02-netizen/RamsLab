import { meetingModeLabel, safeHttpUrl } from "./mode";

export function meetingPlaceSummary(meeting: {
  mode?: "ONLINE" | "OFFLINE" | null;
  location?: string | null;
  meetingLink?: string | null;
}) {
  const mode = meetingModeLabel(meeting.mode);

  if (meeting.mode === "OFFLINE") {
    const room = meeting.location?.trim();
    return room ? `${mode} · ${room}` : mode;
  }

  if (meeting.mode === "ONLINE") {
    const link = safeHttpUrl(meeting.meetingLink);
    if (!link) return mode;

    try {
      const host = new URL(link).hostname.replace(/^www\./, "");
      return host ? `${mode} · ${host}` : mode;
    } catch {
      return mode;
    }
  }

  return mode;
}
