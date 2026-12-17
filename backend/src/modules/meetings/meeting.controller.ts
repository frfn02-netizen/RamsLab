import type { Request, Response } from "express";
import { ZodError } from "zod";
import { HttpError } from "../../middlewares/error.middleware.js";
import {
  cancelMeetingSchema,
  conflictCheckSchema,
  createMeetingSchema,
  updateMeetingSchema,
} from "./meeting.schema.js";
import { calendarFilename } from "./calendar-ics.js";
import {
  cancelMeeting,
  checkConflicts,
  createMeeting,
  deleteMeeting,
  getMeetingAgenda,
  getMeeting,
  getMeetingCalendar,
  getMeetingCalendarIcs,
  getMeetings,
  updateMeeting,
  type MeetingDeleteScope,
} from "./meeting.service.js";

function fail(res: Response, error: unknown, fallback: string) {
  if (error instanceof ZodError) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: error.issues,
    });
  }
  if (error instanceof HttpError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
      ...(error.code ? { code: error.code } : {}),
    });
  }
  return res.status(500).json({ success: false, message: fallback });
}

function parseOptionalDate(value: unknown): Date | undefined {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string") {
    throw new HttpError(400, "Invalid date range");
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new HttpError(400, "Invalid date range");
  }
  return date;
}

export async function getMeetingListController(req: Request, res: Response) {
  try {
    const meetings = await getMeetings(req.user!, {
      from: parseOptionalDate(req.query.from),
      to: parseOptionalDate(req.query.to),
    });
    return res.json({ success: true, data: meetings });
  } catch (error) {
    return fail(res, error, "Failed to fetch meetings");
  }
}

export async function getMeetingCalendarController(
  req: Request,
  res: Response,
) {
  try {
    const meetings = await getMeetingCalendar(req.user!, {
      from: parseOptionalDate(req.query.from),
      to: parseOptionalDate(req.query.to),
    });
    return res.json({ success: true, data: meetings });
  } catch (error) {
    return fail(res, error, "Failed to fetch meeting calendar");
  }
}

export async function getMeetingAgendaController(req: Request, res: Response) {
  try {
    const limit =
      typeof req.query.limit === "string" && /^\d+$/.test(req.query.limit)
        ? Number(req.query.limit)
        : undefined;
    const offset =
      typeof req.query.offset === "string" && /^\d+$/.test(req.query.offset)
        ? Number(req.query.offset)
        : undefined;
    const agenda = await getMeetingAgenda(req.user!, {
      from: parseOptionalDate(req.query.from),
      to: parseOptionalDate(req.query.to),
      limit,
      offset,
    });
    return res.json({ success: true, data: agenda });
  } catch (error) {
    return fail(res, error, "Failed to fetch meeting agenda");
  }
}

export async function getMeetingController(req: Request, res: Response) {
  try {
    const meeting = await getMeeting(req.params.id as string, req.user!);
    return res.json({ success: true, data: meeting });
  } catch (error) {
    return fail(res, error, "Failed to fetch meeting");
  }
}

export async function getMeetingCalendarIcsController(
  req: Request,
  res: Response,
) {
  try {
    const id = req.params.id as string;
    const ics = await getMeetingCalendarIcs(id, req.user!);
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${calendarFilename(id)}"`,
    );
    return res.status(200).send(ics);
  } catch (error) {
    return fail(res, error, "Failed to generate meeting calendar file");
  }
}

export async function createMeetingController(req: Request, res: Response) {
  try {
    const input = createMeetingSchema.parse(req.body);
    const result = await createMeeting(input, req.user!);
    return res.status(201).json({ success: true, data: result });
  } catch (error) {
    return fail(res, error, "Failed to create meeting");
  }
}

export async function updateMeetingController(req: Request, res: Response) {
  try {
    const input = updateMeetingSchema.parse(req.body);
    const result = await updateMeeting(
      req.params.id as string,
      input,
      req.user!,
    );
    return res.json({ success: true, data: result });
  } catch (error) {
    return fail(res, error, "Failed to update meeting");
  }
}

export async function cancelMeetingController(req: Request, res: Response) {
  try {
    const result = await cancelMeeting(
      req.params.id as string,
      cancelMeetingSchema.parse(req.body ?? {}),
      req.user!,
    );
    return res.json({ success: true, data: result });
  } catch (error) {
    return fail(res, error, "Failed to cancel meeting");
  }
}

function parseDeleteScope(value: unknown): MeetingDeleteScope {
  if (value === undefined || value === "" || value === "single") {
    return "single";
  }
  if (value === "series") return "series";
  throw new HttpError(400, "Invalid delete scope");
}

export async function deleteMeetingController(req: Request, res: Response) {
  try {
    const deleted = await deleteMeeting(
      req.params.id as string,
      req.user!,
      parseDeleteScope(req.query.scope),
    );
    return res.json({
      success: true,
      message:
        deleted > 1
          ? `${deleted} recurring meetings deleted successfully`
          : "Meeting deleted successfully",
      data: { deletedCount: deleted },
    });
  } catch (error) {
    return fail(res, error, "Failed to delete meeting");
  }
}

export async function checkConflictsController(req: Request, res: Response) {
  try {
    const input = conflictCheckSchema.parse(req.body);
    const conflicts = await checkConflicts(input, req.user!);
    return res.json({ success: true, data: conflicts });
  } catch (error) {
    return fail(res, error, "Failed to check meeting conflicts");
  }
}
