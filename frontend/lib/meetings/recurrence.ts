import type {
  MeetingRecurrenceRule,
  RecurrenceFrequency,
  RecurrenceFrequencyInput,
} from "@/types/meetings";

/**
 * Mirrors backend/src/modules/meetings/meeting.recurrence.ts so the form
 * preview matches the instances the API will create.
 */
export const MEETING_TIME_ZONE = "Asia/Jakarta";
export const MAX_RECURRENCE_INSTANCES = 24;
export const RECURRENCE_LIMIT_MESSAGE =
  "Recurring meetings cannot exceed 24 occurrences";
export const RECURRENCE_UNTIL_MESSAGE =
  "Repeat until must be on or after the meeting date.";

export interface MeetingOccurrencePreview {
  startAt: Date;
  endAt: Date;
}

export interface RecurrencePreview {
  occurrences: MeetingOccurrencePreview[];
  count: number;
  exceedsLimit: boolean;
  error: string | null;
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

function isValidDate(value: Date) {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function parseDateKey(value: string): DateParts | null {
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

export function recurrenceFrequencyLabel(
  frequency: RecurrenceFrequency | RecurrenceFrequencyInput,
) {
  if (frequency === "WEEKLY") return "Weekly";
  if (frequency === "MONTHLY") return "Monthly";
  return "Does not repeat";
}

export function previewRecurringMeetings(
  startAt: Date,
  endAt: Date,
  frequency: RecurrenceFrequencyInput,
  until: string | null | undefined,
): RecurrencePreview {
  const empty: RecurrencePreview = {
    occurrences: [],
    count: 0,
    exceedsLimit: false,
    error: null,
  };

  if (frequency === "NONE") return empty;
  if (!until) {
    return { ...empty, error: "Choose a date to stop repeating this meeting." };
  }
  if (!isValidDate(startAt) || !isValidDate(endAt)) {
    return {
      ...empty,
      error: "Choose a valid meeting date and time before repeating it.",
    };
  }

  const untilParts = parseDateKey(until);
  if (!untilParts) {
    return { ...empty, error: "Repeat until date is invalid." };
  }

  const anchor = zonedParts(startAt);
  const anchorDate: DateParts = {
    year: anchor.year,
    month: anchor.month,
    day: anchor.day,
  };
  if (utcDateFromParts(untilParts) < utcDateFromParts(anchorDate)) {
    return { ...empty, error: RECURRENCE_UNTIL_MESSAGE };
  }

  const untilTime = utcDateFromParts(untilParts);
  const durationMs = endAt.getTime() - startAt.getTime();
  const timeOfDay = {
    hour: anchor.hour,
    minute: anchor.minute,
    second: anchor.second,
    millisecond: anchor.millisecond,
  };
  const occurrences: MeetingOccurrencePreview[] = [];

  for (let index = 0; ; index += 1) {
    const target =
      frequency === "WEEKLY"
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
      return {
        occurrences,
        count: occurrences.length,
        exceedsLimit: true,
        error: RECURRENCE_LIMIT_MESSAGE,
      };
    }
  }

  return {
    occurrences,
    count: occurrences.length,
    exceedsLimit: false,
    error: null,
  };
}

export function recurrenceRuleLabel(rule: MeetingRecurrenceRule | null | undefined) {
  return rule ? recurrenceFrequencyLabel(rule.frequency) : null;
}

export function formatRecurrenceDate(value: Date) {
  return value.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
