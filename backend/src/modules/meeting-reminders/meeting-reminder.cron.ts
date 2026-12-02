import crypto from "node:crypto";
import type { Request, Response } from "express";

import { env } from "../../config/env.js";
import { readMeetingReminderConfig } from "../../config/meeting-reminders.js";
import { runMeetingReminderCycle } from "./meeting-reminder.service.js";

export function validCronAuthorization(request: Request) {
  const secret = env.CRON_SECRET?.trim();
  const authorization = request.get("authorization");
  if (!secret || !authorization) return false;

  const expected = Buffer.from(`Bearer ${secret}`);
  const provided = Buffer.from(authorization);
  if (provided.length !== expected.length) return false;

  return crypto.timingSafeEqual(provided, expected);
}

export async function runMeetingReminderCron() {
  const config = readMeetingReminderConfig();
  return runMeetingReminderCycle({ config, logger: console });
}

export async function meetingReminderCronController(
  req: Request,
  res: Response,
) {
  res.setHeader("Cache-Control", "no-store");
  if (!validCronAuthorization(req)) {
    return res.status(401).json({
      success: false,
      message: "Invalid cron authorization",
    });
  }

  try {
    const summary = await runMeetingReminderCron();
    return res.json({ success: true, data: summary });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Meeting reminder cron failed",
    });
  }
}
