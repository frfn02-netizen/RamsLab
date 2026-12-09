import { z } from "zod";
import { isSafeMeetingUrl } from "../../lib/url-security.js";
import {
  RECURRENCE_UNTIL_MESSAGE,
  dateKeyInMeetingTimeZone,
  parseDateKey,
} from "./meeting.recurrence.js";
import { MEETING_MODES } from "./meeting.types.js";

const objectId = z
  .string()
  .trim()
  .regex(/^[a-f\d]{24}$/i, "Invalid user id");

const meetingLink = z
  .string()
  .trim()
  .url("Meeting link must be a valid URL")
  .refine(isSafeMeetingUrl, "Meeting link must be a valid HTTP(S) URL")
  .max(1000)
  .nullable()
  .optional();

const meetingMode = z.enum(MEETING_MODES);

const recurrenceFrequency = z.enum(["NONE", "WEEKLY", "MONTHLY"]);

const recurrenceUntil = z
  .string()
  .trim()
  .refine(
    (value) => parseDateKey(value) !== null,
    "Repeat until date must use YYYY-MM-DD",
  );

const recurrence = z
  .object({
    frequency: recurrenceFrequency,
    until: recurrenceUntil.nullable().optional(),
  })
  .default({ frequency: "NONE" });

/**
 * Client/organization is optional. Empty or whitespace-only input is
 * normalized to null so the database never stores dirty empty strings.
 * `undefined` is preserved on update so omitted fields remain untouched.
 */
export function normalizeClientName(
  value: unknown,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") return value as unknown as string;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

const clientNameCreate = z.preprocess(
  (value) => normalizeClientName(value) ?? null,
  z.string().max(200, "Client name is too long").nullable(),
);
const clientNameUpdate = z.preprocess(
  normalizeClientName,
  z.string().max(200, "Client name is too long").nullable().optional(),
);
const location = z
  .string()
  .trim()
  .max(300, "Location is too long")
  .nullable()
  .optional();

const additionalReminderEmail = z
  .string()
  .trim()
  .toLowerCase()
  .email("Reminder email must be a valid email address")
  .max(320, "Reminder email is too long");

const additionalReminderEmails = z
  .array(additionalReminderEmail)
  .max(50, "Too many reminder email addresses")
  .default([]);

const manualParticipantEmail = z
  .string()
  .trim()
  .toLowerCase()
  .email("Manual participant email must be a valid email address")
  .max(320, "Manual participant email is too long");

function uniqueEmails(values: string[]) {
  return [...new Set(values)];
}

const manualInternalParticipantsCreate = z
  .array(manualParticipantEmail)
  .max(100, "Too many manual internal participants")
  .default([])
  .transform(uniqueEmails);
const manualInternalParticipantsUpdate = z
  .array(manualParticipantEmail)
  .max(100, "Too many manual internal participants")
  .transform(uniqueEmails)
  .optional();

const meetingFields = {
  title: z.string().trim().min(1, "Title is required").max(200),
  description: z.string().trim().max(5000).default(""),
  clientName: clientNameCreate,
  mode: meetingMode,
  location,
  startAt: z.coerce.date(),
  endAt: z.coerce.date(),
  /** Legacy single PIC input; normalized into `primaryPicIds`. */
  primaryPicId: objectId.optional(),
  primaryPicIds: z
    .array(objectId)
    .min(1, "Select at least one primary PIC")
    .max(10, "Too many primary PICs")
    .optional(),
  picIds: z.array(objectId).min(1).max(10),
  participantIds: z.array(objectId).max(100).default([]),
  manualInternalParticipants: manualInternalParticipantsCreate,
  meetingLink,
  additionalReminderEmails,
  recurrence,
};

/**
 * Merges the legacy single-PIC input with the multi-select field so old
 * clients and new clients produce the same normalized selection.
 */
export function mergedPrimaryPicIds(
  primaryPicId: string | undefined,
  primaryPicIds: string[] | undefined,
): string[] {
  return [
    ...new Set([
      ...(primaryPicIds ?? []),
      ...(primaryPicId ? [primaryPicId] : []),
    ]),
  ];
}

export const createMeetingSchema = z
  .object(meetingFields)
  .superRefine((meeting, context) => {
    if (meeting.mode === "OFFLINE" && !meeting.location?.trim()) {
      context.addIssue({
        code: "custom",
        path: ["location"],
        message: "A physical location is required for offline meetings",
      });
    }
    if (meeting.mode === "ONLINE" && !meeting.meetingLink) {
      context.addIssue({
        code: "custom",
        path: ["meetingLink"],
        message: "A meeting URL is required for online meetings",
      });
    }

    if (
      meeting.primaryPicIds &&
      new Set(meeting.primaryPicIds).size !== meeting.primaryPicIds.length
    ) {
      context.addIssue({
        code: "custom",
        path: ["primaryPicIds"],
        message: "Primary PIC list contains duplicate IDs",
      });
    }

    const primaryPicIds = mergedPrimaryPicIds(
      meeting.primaryPicId,
      meeting.primaryPicIds,
    );
    if (primaryPicIds.length === 0) {
      context.addIssue({
        code: "custom",
        path: ["primaryPicIds"],
        message: "Select at least one primary PIC",
      });
    } else if (!primaryPicIds.every((id) => meeting.picIds.includes(id))) {
      context.addIssue({
        code: "custom",
        path: ["picIds"],
        message: "Primary PIC must be included in the PIC list",
      });
    }

    const uniquePicIds = new Set(meeting.picIds);
    if (uniquePicIds.size !== meeting.picIds.length) {
      context.addIssue({
        code: "custom",
        path: ["picIds"],
        message: "PIC list contains duplicate IDs",
      });
    }

    if (meeting.recurrence.frequency !== "NONE") {
      if (!meeting.recurrence.until) {
        context.addIssue({
          code: "custom",
          path: ["recurrence", "until"],
          message: "Repeat until date is required",
        });
      } else if (
        meeting.recurrence.until < dateKeyInMeetingTimeZone(meeting.startAt)
      ) {
        context.addIssue({
          code: "custom",
          path: ["recurrence", "until"],
          message: RECURRENCE_UNTIL_MESSAGE,
        });
      }
    }
  });

export const updateMeetingSchema = z
  .object({
    expectedUpdatedAt: z.coerce.date().optional(),
    title: meetingFields.title.optional(),
    description: z.string().trim().max(5000).optional(),
    clientName: clientNameUpdate,
    mode: meetingMode.optional(),
    location,
    startAt: z.coerce.date().optional(),
    endAt: z.coerce.date().optional(),
    /** Legacy single PIC input; normalized into `primaryPicIds`. */
    primaryPicId: objectId.optional(),
    primaryPicIds: z
      .array(objectId)
      .min(1, "Select at least one primary PIC")
      .max(10, "Too many primary PICs")
      .optional(),
    picIds: z.array(objectId).min(1).max(10).optional(),
    participantIds: z.array(objectId).max(100).optional(),
    manualInternalParticipants: manualInternalParticipantsUpdate,
    meetingLink,
    additionalReminderEmails: z
      .array(additionalReminderEmail)
      .max(50, "Too many reminder email addresses")
      .optional(),
  })
  .superRefine((meeting, context) => {
    if (
      meeting.primaryPicIds &&
      new Set(meeting.primaryPicIds).size !== meeting.primaryPicIds.length
    ) {
      context.addIssue({
        code: "custom",
        path: ["primaryPicIds"],
        message: "Primary PIC list contains duplicate IDs",
      });
    }

    if (meeting.picIds) {
      const primaryPicIds = mergedPrimaryPicIds(
        meeting.primaryPicId,
        meeting.primaryPicIds,
      );
      if (!primaryPicIds.every((id) => meeting.picIds!.includes(id))) {
        context.addIssue({
          code: "custom",
          path: ["picIds"],
          message: "Primary PIC must be included in the PIC list",
        });
      }

      const uniquePicIds = new Set(meeting.picIds);
      if (uniquePicIds.size !== meeting.picIds.length) {
        context.addIssue({
          code: "custom",
          path: ["picIds"],
          message: "PIC list contains duplicate IDs",
        });
      }
    }
  });

export const cancelMeetingSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
});

export const conflictCheckSchema = z
  .object({
    startAt: z.coerce.date(),
    endAt: z.coerce.date(),
    picIds: z.array(objectId).max(10).default([]),
    participantIds: z.array(objectId).max(100).default([]),
    excludeId: objectId.optional(),
    recurrence: z
      .object({
        frequency: recurrenceFrequency,
        until: recurrenceUntil.nullable().optional(),
      })
      .optional(),
  })
  .superRefine((meeting, context) => {
    const uniquePicIds = new Set(meeting.picIds);
    if (uniquePicIds.size !== meeting.picIds.length) {
      context.addIssue({
        code: "custom",
        path: ["picIds"],
        message: "PIC list contains duplicate IDs",
      });
    }
    if (meeting.recurrence && meeting.recurrence.frequency !== "NONE") {
      if (!meeting.recurrence.until) {
        context.addIssue({
          code: "custom",
          path: ["recurrence", "until"],
          message: "Repeat until date is required",
        });
      } else if (
        meeting.recurrence.until < dateKeyInMeetingTimeZone(meeting.startAt)
      ) {
        context.addIssue({
          code: "custom",
          path: ["recurrence", "until"],
          message: RECURRENCE_UNTIL_MESSAGE,
        });
      }
    }
  });

export type CreateMeetingInput = z.infer<typeof createMeetingSchema>;
export type UpdateMeetingInput = z.infer<typeof updateMeetingSchema>;
export type CancelMeetingInput = z.infer<typeof cancelMeetingSchema>;
export type ConflictCheckInput = z.infer<typeof conflictCheckSchema>;
