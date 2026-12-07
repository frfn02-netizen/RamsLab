import { HttpError } from "../../middlewares/error.middleware.js";

/**
 * Recurring meetings are materialized as concrete documents. These helpers are
 * pure so the API and the unit tests share the same deterministic expansion.
 */
export const MEETING_TIME_ZONE = "Asia/Jakarta";
export const MAX_RECURRENCE_INSTANCES = 24;
export const RECURRENCE_LIMIT_MESSAGE =
  "Recurring meetings cannot exceed 24 occurrences";
export const RECURRENCE_UNTIL_MESSAGE =
  "Repeat until date must be on or after the meeting start date";

export const RECURRENCE_FREQUENCIES = ["WEEKLY", "MONTHLY"] as const;
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];

export interface MeetingRecurrenceRule {
  frequency: RecurrenceFrequency;
  /** Normalized ISO calendar date, `YYYY-MM-DD`. */
  until: string;
}

export interface MeetingOccurrence {
  startAt: Date;
  endAt: Date;
}

type DateParts = {
  year: number;
  month: number;
  day: number;
};

type ZonedParts = DateParts & {
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
};

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function isValidDate(value: Date) {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

/** Parses a `YYYY-MM-DD` key as a calendar date, not an instant. */
export function parseDateKey(value: string): DateParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function dateKeyFromParts(parts: DateParts) {
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}

function zonedParts(date: Date, timeZone = MEETING_TIME_ZONE): ZonedParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const values: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") values[part.type] = part.value;
  }
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour) % 24,
    minute: Number(values.minute),
    second: Number(values.second),
    millisecond: date.getMilliseconds(),
  };
}

/** Returns the wall-clock calendar date of an instant in the meeting timezone. */
export function dateKeyInMeetingTimeZone(date: Date): string {
  return dateKeyFromParts(zonedParts(date));
}

function timeZoneOffsetMs(date: Date, timeZone: string) {
  const parts = zonedParts(date, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    parts.millisecond,
  );
  return asUtc - date.getTime();
}

/**
 * Builds the UTC instant for a Jakarta wall-clock date and time. Jakarta has a
 * fixed +07:00 offset, so no DST ambiguity exists.
 */
function zonedDateTimeToInstant(
  date: DateParts,
  time: Pick<ZonedParts, "hour" | "minute" | "second" | "millisecond">,
  timeZone: string,
) {
  const utcGuess = Date.UTC(
    date.year,
    date.month - 1,
    date.day,
    time.hour,
    time.minute,
    time.second,
    time.millisecond,
  );
  const offset = timeZoneOffsetMs(new Date(utcGuess), timeZone);
  return new Date(utcGuess - offset);
}

function utcDateFromParts(parts: DateParts) {
  return Date.UTC(parts.year, parts.month - 1, parts.day);
}

function addMonthsClamped(anchor: DateParts, months: number): DateParts {
  const absoluteMonth = anchor.month - 1 + months;
  const year = anchor.year + Math.floor(absoluteMonth / 12);
  const month = ((absoluteMonth % 12) + 12) % 12;
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return {
    year,
    month: month + 1,
    day: Math.min(anchor.day, daysInMonth),
  };
}

/**
 * Expands a recurring meeting into materialized occurrences. The wall-clock
 * time-of-day and the exact duration are preserved for every instance. The
 * first occurrence is always the meeting's original start instant.
 */
export function generateRecurringMeetingDates(
  startAt: Date,
  endAt: Date,
  rule: MeetingRecurrenceRule,
): MeetingOccurrence[] {
  if (!isValidDate(startAt)) {
    throw new HttpError(400, "Start time is invalid");
  }
  if (!isValidDate(endAt)) {
    throw new HttpError(400, "End time is invalid");
  }

  const untilParts = parseDateKey(rule.until);
  if (!untilParts) {
    throw new HttpError(400, "Repeat until date is invalid");
  }

  const anchor = zonedParts(startAt);
  const anchorDate: DateParts = {
    year: anchor.year,
    month: anchor.month,
    day: anchor.day,
  };
  if (utcDateFromParts(untilParts) < utcDateFromParts(anchorDate)) {
    throw new HttpError(400, RECURRENCE_UNTIL_MESSAGE);
  }

  const untilTime = utcDateFromParts(untilParts);
  const durationMs = endAt.getTime() - startAt.getTime();
  const timeOfDay = {
    hour: anchor.hour,
    minute: anchor.minute,
    second: anchor.second,
    millisecond: anchor.millisecond,
  };
  const occurrences: MeetingOccurrence[] = [];

  for (let index = 0; ; index += 1) {
    const target =
      rule.frequency === "WEEKLY"
        ? addDays(anchorDate, index * 7)
        : addMonthsClamped(anchorDate, index);

    if (utcDateFromParts(target) > untilTime) break;

    const occurrenceStart = zonedDateTimeToInstant(
      target,
      timeOfDay,
      MEETING_TIME_ZONE,
    );
    occurrences.push({
      startAt: occurrenceStart,
      endAt: new Date(occurrenceStart.getTime() + durationMs),
    });

    if (occurrences.length > MAX_RECURRENCE_INSTANCES) {
      throw new HttpError(400, RECURRENCE_LIMIT_MESSAGE);
    }
  }

  return occurrences;
}

function addDays(anchor: DateParts, days: number): DateParts {
  const date = new Date(
    Date.UTC(anchor.year, anchor.month - 1, anchor.day + days),
  );
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}
