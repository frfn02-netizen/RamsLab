import type { MeetingMode } from "@/types/meetings";

export type MeetingModeView = MeetingMode | null;

export function meetingModeLabel(mode: MeetingMode | null | undefined) {
  if (mode === "ONLINE") return "Online";
  if (mode === "OFFLINE") return "Offline";
  return "Not specified";
}

export function meetingModeAriaLabel(mode: MeetingMode | null | undefined) {
  if (mode === undefined) return "Meeting mode unavailable";
  if (mode === "ONLINE") return "Online meeting";
  if (mode === "OFFLINE") return "Offline meeting";
  return "Meeting mode not specified";
}

export function safeMeetingUrl(value: string | null | undefined) {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;

    const hostname = url.hostname.toLowerCase();
    if (!hostname) return null;
    // Reject bare single-label hosts such as `https://gmeet/`; keep IPv4 and
    // bracketed IPv6 literals usable.
    if (!hostname.startsWith("[") && !hostname.includes(".")) return null;

    return url.toString();
  } catch {
    return null;
  }
}
