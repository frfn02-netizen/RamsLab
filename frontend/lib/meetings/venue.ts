import { meetingModeLabel } from "./mode";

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

  // Online meetings show the mode only; the join link has its own row so the
  // footer never repeats raw URL text.
  return mode;
}
