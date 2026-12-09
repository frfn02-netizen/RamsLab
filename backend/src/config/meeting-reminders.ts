import cron from "node-cron";

import {
  DEFAULT_MEETING_REMINDER_INTERVALS_MINUTES,
  MEETING_REMINDER_DEFAULT_CRON_SCHEDULE,
  MEETING_REMINDER_DEFAULT_POLL_MS,
  MEETING_REMINDER_LEASE_MS,
  MEETING_REMINDER_MAX_ATTEMPTS,
  MEETING_REMINDER_MAX_INTERVAL_MINUTES,
  MEETING_REMINDER_MIN_INTERVAL_MINUTES,
  MEETING_REMINDER_RETRY_BASE_MS,
  MEETING_REMINDER_RETRY_CAP_MS,
  MEETING_REMINDER_TIMEZONE,
} from "../modules/meeting-reminders/meeting-reminder.constants.js";
import { env as validatedEnv } from "./env.js";

export interface MeetingReminderRuntimeConfig {
  intervals: number[];
  cronSchedule: string;
  pollMs: number;
  timezone: string;
  maxAttempts: number;
  leaseMs: number;
  retryBaseMs: number;
  retryCapMs: number;
}

export interface MeetingReminderEnv {
  MEETING_REMINDER_INTERVALS_MINUTES?: string | number[];
  MEETING_REMINDER_CRON_SCHEDULE?: string;
  MEETING_REMINDER_POLL_MS?: string;
  MEETING_REMINDER_TIMEZONE?: string;
  MEETING_REMINDER_MAX_ATTEMPTS?: string;
  MEETING_REMINDER_LEASE_MS?: string;
  MEETING_REMINDER_RETRY_BASE_MS?: string;
  MEETING_REMINDER_RETRY_CAP_MS?: string;
}

function readInteger(
  value: string | undefined,
  fallback: number,
  name: string,
  minimum: number,
  maximum: number,
): number {
  if (value === undefined || value.trim() === "") return fallback;
  if (!/^\d+$/.test(value.trim())) {
    throw new Error(`${name} must be a whole number`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${name} must be between ${minimum} and ${maximum}`);
  }
  return parsed;
}

function readTimezone(value: string | undefined): string {
  const timezone = value?.trim() || MEETING_REMINDER_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date());
  } catch {
    throw new Error("MEETING_REMINDER_TIMEZONE must be a valid IANA timezone");
  }
  return timezone;
}

function sortIntervals(intervals: readonly number[]): number[] {
  return [...new Set(intervals)].sort((left, right) => right - left);
}

function readIntervals(value: string | number[] | undefined): number[] {
  if (Array.isArray(value)) {
    return sortIntervals(value);
  }

  if (value === undefined || value.trim() === "") {
    return [...DEFAULT_MEETING_REMINDER_INTERVALS_MINUTES];
  }

  const parts = value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    throw new Error(
      "MEETING_REMINDER_INTERVALS_MINUTES must include at least one interval",
    );
  }

  const intervals = parts.map((part) => {
    if (!/^\d+$/.test(part)) {
      throw new Error(
        "MEETING_REMINDER_INTERVALS_MINUTES must be a comma-separated list of positive integers",
      );
    }
    const minutes = Number(part);
    if (
      !Number.isSafeInteger(minutes) ||
      minutes < MEETING_REMINDER_MIN_INTERVAL_MINUTES ||
      minutes > MEETING_REMINDER_MAX_INTERVAL_MINUTES
    ) {
      throw new Error(
        `MEETING_REMINDER_INTERVALS_MINUTES entries must be between ${MEETING_REMINDER_MIN_INTERVAL_MINUTES} and ${MEETING_REMINDER_MAX_INTERVAL_MINUTES} minutes`,
      );
    }
    return minutes;
  });

  return sortIntervals(intervals);
}

function readCronSchedule(value: string | undefined): string {
  const schedule = value?.trim() || MEETING_REMINDER_DEFAULT_CRON_SCHEDULE;
  if (!cron.validate(schedule)) {
    throw new Error(
      "MEETING_REMINDER_CRON_SCHEDULE must be a valid cron expression",
    );
  }
  return schedule;
}

export function readMeetingReminderConfig(
  env: MeetingReminderEnv = validatedEnv,
): MeetingReminderRuntimeConfig {
  const retryBaseMs = readInteger(
    env.MEETING_REMINDER_RETRY_BASE_MS,
    MEETING_REMINDER_RETRY_BASE_MS,
    "MEETING_REMINDER_RETRY_BASE_MS",
    1_000,
    3_600_000,
  );
  const retryCapMs = readInteger(
    env.MEETING_REMINDER_RETRY_CAP_MS,
    MEETING_REMINDER_RETRY_CAP_MS,
    "MEETING_REMINDER_RETRY_CAP_MS",
    retryBaseMs,
    86_400_000,
  );

  return {
    intervals: readIntervals(env.MEETING_REMINDER_INTERVALS_MINUTES),
    cronSchedule: readCronSchedule(env.MEETING_REMINDER_CRON_SCHEDULE),
    pollMs: readInteger(
      env.MEETING_REMINDER_POLL_MS,
      MEETING_REMINDER_DEFAULT_POLL_MS,
      "MEETING_REMINDER_POLL_MS",
      1_000,
      3_600_000,
    ),
    timezone: readTimezone(env.MEETING_REMINDER_TIMEZONE),
    maxAttempts: readInteger(
      env.MEETING_REMINDER_MAX_ATTEMPTS,
      MEETING_REMINDER_MAX_ATTEMPTS,
      "MEETING_REMINDER_MAX_ATTEMPTS",
      1,
      10,
    ),
    leaseMs: readInteger(
      env.MEETING_REMINDER_LEASE_MS,
      MEETING_REMINDER_LEASE_MS,
      "MEETING_REMINDER_LEASE_MS",
      15_000,
      3_600_000,
    ),
    retryBaseMs,
    retryCapMs,
  };
}
