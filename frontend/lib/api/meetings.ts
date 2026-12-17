import { apiRequest, apiRequestBlob, apiRequestWithMeta } from "./client";
import type {
  Meeting,
  MeetingAgendaPage,
  MeetingCalendarEvent,
  MeetingConflict,
  MeetingInput,
  MeetingSaveResult,
  MeetingUpdateInput,
  UserDirectoryEntry,
} from "@/types/meetings";

export const getMeetings = (params: { from?: string; to?: string } = {}) => {
  const query = new URLSearchParams();
  if (params.from) query.set("from", params.from);
  if (params.to) query.set("to", params.to);
  return apiRequest<Meeting[]>(
    `/meetings${query.size ? `?${query.toString()}` : ""}`,
  );
};

export const getMeetingCalendar = (
  params: { from?: string; to?: string } = {},
) => {
  const query = new URLSearchParams();
  if (params.from) query.set("from", params.from);
  if (params.to) query.set("to", params.to);
  return apiRequest<MeetingCalendarEvent[]>(
    `/meetings/calendar${query.size ? `?${query.toString()}` : ""}`,
  );
};

export const getMeetingAgenda = (
  params: { from?: string; to?: string; limit?: number; offset?: number } = {},
) => {
  const query = new URLSearchParams();
  if (params.from) query.set("from", params.from);
  if (params.to) query.set("to", params.to);
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  if (params.offset !== undefined) query.set("offset", String(params.offset));
  return apiRequest<MeetingAgendaPage>(
    `/meetings/agenda${query.size ? `?${query.toString()}` : ""}`,
  );
};

export const getMeeting = (id: string) =>
  apiRequest<Meeting>(`/meetings/${encodeURIComponent(id)}`);

export const getMeetingCalendarIcs = (id: string) =>
  apiRequestBlob(`/meetings/${encodeURIComponent(id)}/calendar.ics`, {
    headers: { Accept: "text/calendar" },
  });

export const downloadMeetingCalendarIcs = getMeetingCalendarIcs;

export const createMeeting = (input: MeetingInput) =>
  apiRequest<MeetingSaveResult>("/meetings", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const updateMeeting = (id: string, input: MeetingUpdateInput) =>
  apiRequest<MeetingSaveResult>(`/meetings/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });

export const cancelMeeting = (id: string, reason?: string) =>
  apiRequest<Meeting>(`/meetings/${encodeURIComponent(id)}/cancel`, {
    method: "POST",
    body: JSON.stringify(reason?.trim() ? { reason: reason.trim() } : {}),
  });

export const deleteMeeting = async (
  id: string,
  scope: "single" | "series" = "single",
) => {
  const query = scope === "series" ? "?scope=series" : "";
  await apiRequestWithMeta(
    `/meetings/${encodeURIComponent(id)}${query}`,
    { method: "DELETE" },
  );
};

export const checkMeetingConflicts = (input: {
  startAt: string;
  endAt: string;
  picIds?: string[];
  participantIds: string[];
  excludeId?: string;
  recurrence?: {
    frequency: "NONE" | "WEEKLY" | "MONTHLY";
    until?: string | null;
  };
}) =>
  apiRequest<MeetingConflict[]>("/meetings/conflicts/check", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const getUserDirectory = () =>
  apiRequest<UserDirectoryEntry[]>("/users/directory");
