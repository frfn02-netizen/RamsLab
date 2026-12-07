import { getMeetingStatus } from "./status";
import type { Meeting, MeetingCalendarEvent } from "@/types/meetings";

export function meetingToCalendarEvent(meeting: Meeting): MeetingCalendarEvent {
  const primaryPic =
    meeting.primaryPic ??
    meeting.pics?.find((pic) => pic.id === meeting.primaryPicId);
  const participantCount =
    meeting.participants?.length || meeting.participantIds?.length || 0;

  return {
    _id: meeting._id,
    title: meeting.title,
    startAt: meeting.startAt,
    endAt: meeting.endAt,
    createdBy: meeting.createdBy
      ? {
          id: meeting.createdBy.id,
          displayName: meeting.createdBy.displayName,
          role: meeting.createdBy.role,
        }
      : null,
    canViewDetails: true,
    status: meeting.status ?? getMeetingStatus(meeting),
    clientName: meeting.clientName,
    mode: meeting.mode,
    location: meeting.location,
    meetingLink: meeting.meetingLink ?? null,
    ...(primaryPic?.displayName
      ? { primaryPicName: primaryPic.displayName }
      : {}),
    ...(participantCount > 0 ? { participantCount } : {}),
    involvesHighlightedUser: meeting.involvesHighlightedUser,
    recurrenceGroupId: meeting.recurrenceGroupId ?? null,
    recurrenceRule: meeting.recurrenceRule ?? null,
  };
}
