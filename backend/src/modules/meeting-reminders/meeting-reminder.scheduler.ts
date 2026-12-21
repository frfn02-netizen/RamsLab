import cron, {
  type ScheduledTask,
  type TaskFn,
  type TaskOptions,
} from "node-cron";

import { readMeetingReminderConfig } from "../../config/meeting-reminders.js";
import { runMeetingDeliveryCycle } from "./meeting-reminder.cron.js";
import {
  runMeetingReminderCycle,
  type MeetingReminderLogger,
} from "./meeting-reminder.service.js";

export const MEETING_REMINDER_SCHEDULER_NAME = "meeting-reminder-scheduler";

type MeetingReminderCycleRunner = typeof runMeetingReminderCycle;
type MeetingReminderSchedule = (
  expression: string,
  func: TaskFn,
  options?: TaskOptions,
) => ScheduledTask;

export interface MeetingReminderSchedulerOptions {
  runCycle?: MeetingReminderCycleRunner;
  logger?: MeetingReminderLogger;
  schedule?: MeetingReminderSchedule;
}

let scheduledTask: ScheduledTask | null = null;
let isRunning = false;
let schedulerLogger: MeetingReminderLogger = console;

export function isMeetingReminderCycleRunning() {
  return isRunning;
}

export function startMeetingReminderScheduler(
  options: MeetingReminderSchedulerOptions = {},
) {
  const logger = options.logger ?? console;
  schedulerLogger = logger;

  if (scheduledTask) {
    logger.warn("Meeting reminder scheduler is already running");
    return;
  }

  let config: ReturnType<typeof readMeetingReminderConfig>;
  try {
    config = readMeetingReminderConfig();
  } catch (error) {
    logger.error(
      "Meeting reminder scheduler was not started because its configuration is invalid",
      error,
    );
    return;
  }

  const runCycle = options.runCycle ?? runMeetingDeliveryCycle;
  const schedule = options.schedule ?? cron.schedule;

  scheduledTask = schedule(
    config.cronSchedule,
    async () => {
      if (isRunning) {
        logger.warn(
          "Skipped a meeting reminder cycle because the previous run is still active",
        );
        return;
      }

      isRunning = true;
      try {
        await runCycle({ logger });
      } catch (error) {
        logger.error(
          "Meeting reminder cycle failed",
          error instanceof Error ? error : new Error(String(error)),
        );
      } finally {
        isRunning = false;
      }
    },
    { name: MEETING_REMINDER_SCHEDULER_NAME, timezone: config.timezone },
  );

  logger.info(
    `Meeting reminder scheduler started (${config.cronSchedule}, ${config.timezone})`,
  );
}

export async function stopMeetingReminderScheduler() {
  const task = scheduledTask;
  if (!task) return;

  scheduledTask = null;
  try {
    await task.stop();
  } catch (error) {
    schedulerLogger.error(
      "Failed to stop the meeting reminder scheduler cleanly",
      error instanceof Error ? error : new Error(String(error)),
    );
  }
}
