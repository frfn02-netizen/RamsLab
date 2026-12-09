import { getMeetingStatus } from "./status";
import type { Meeting, MeetingCalendarEvent } from "@/types/meetings";

export function meetingToCalendarEvent(meeting: Meeting): MeetingCalendarEvent {
  const primaryIds = meeting.primaryPicIds?.length
    ? meeting.primaryPicIds
    : meeting.primaryPicId
      ? [meeting.primaryPicId]
      : [];
  const fallbackPics = primaryIds.length
    ? primaryIds
        .map((id) => meeting.pics?.find((pic) => pic.id === id))
        .filter((pic): pic is NonNullable<typeof pic> => Boolean(pic))
    : meeting.primaryPic
      ? [meeting.primaryPic]
      : [];
  const primaryPics =
    meeting.primaryPics && meeting.primaryPics.length > 0
      ? meeting.primaryPics
      : fallbackPics;
  const primaryPicNames = primaryPics
    .map((pic) => pic.displayName ?? pic.fullName)
    .filter((value): value is string => Boolean(value));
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
    ...(primaryPicNames.length > 0
      ? {
          primaryPicName: primaryPicNames[0],
          primaryPicNames,
        }
      : {}),
    ...(primaryPics.length > 0
      ? {
          primaryPics: primaryPics.map((pic) => ({
            id: pic.id,
            fullName: pic.fullName ?? pic.displayName ?? pic.email,
            email: pic.email,
          })),
        }
      : {}),
    ...(participantCount > 0 ? { participantCount } : {}),
    involvesHighlightedUser: meeting.involvesHighlightedUser,
    recurrenceGroupId: meeting.recurrenceGroupId ?? null,
    recurrenceRule: meeting.recurrenceRule ?? null,
  };
}
