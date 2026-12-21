import crypto from "node:crypto";
import type { Request, Response } from "express";

import { env } from "../../config/env.js";
import { readMeetingReminderConfig } from "../../config/meeting-reminders.js";
import { runMeetingInviteCycle } from "../meeting-invites/meeting-invite.service.js";
import {
  runMeetingReminderCycle,
  type RunMeetingReminderCycleOptions,
} from "./meeting-reminder.service.js";

/**
 * One scheduled pass over meeting email: reminders first, then calendar
 * invites waiting to be sent or retried. An invite failure is logged and does
 * not hide the reminder result.
 */
export async function runMeetingDeliveryCycle(
  options: RunMeetingReminderCycleOptions = {},
) {
  const logger = options.logger ?? console;
  const reminders = await runMeetingReminderCycle(options);
  try {
    const invites = await runMeetingInviteCycle({
      ...(options.now ? { now: options.now } : {}),
      ...(options.config ? { config: options.config } : {}),
      logger,
    });
    return { ...reminders, invites };
  } catch (error) {
    logger.error(
      "Meeting invite cycle failed",
      error instanceof Error ? error : new Error(String(error)),
    );
    return reminders;
  }
}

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
  return runMeetingDeliveryCycle({ config, logger: console });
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
