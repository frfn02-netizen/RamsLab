import "dotenv/config";

import cron from "node-cron";
import { z } from "zod";

import {
  DEFAULT_MEETING_REMINDER_INTERVALS_MINUTES,
  MEETING_REMINDER_DEFAULT_CRON_SCHEDULE,
  MEETING_REMINDER_MAX_INTERVAL_MINUTES,
  MEETING_REMINDER_MIN_INTERVAL_MINUTES,
} from "../modules/meeting-reminders/meeting-reminder.constants.js";

/** A required string variable that must not be empty after trimming. */
function requiredString(name: string) {
  return z.string().trim().min(1, `${name} must be a non-empty string`);
}

/** An optional string variable; when present it must not be empty. */
function optionalString(name: string) {
  return z
    .string()
    .trim()
    .min(1, `${name} must not be empty when set`)
    .optional();
}

/** An optional whole number encoded as a string, with inclusive bounds. */
function optionalIntegerString(name: string, minimum: number, maximum: number) {
  return z
    .string()
    .trim()
    .regex(/^\d+$/, `${name} must be a whole number`)
    .refine((value) => {
      const parsed = Number(value);
      return (
        Number.isSafeInteger(parsed) && parsed >= minimum && parsed <= maximum
      );
    }, `${name} must be between ${minimum} and ${maximum}`)
    .optional();
}

/** Trims and lowercases a value before validating it against an enum. */
function optionalLowercaseEnum<T extends [string, ...string[]]>(
  name: string,
  values: T,
) {
  return z.preprocess(
    (value) => (typeof value === "string" ? value.trim().toLowerCase() : value),
    z
      .enum(values, {
        error: `${name} must be one of ${values.join(", ")}`,
      })
      .optional(),
  );
}

/**
 * Comma-separated reminder lead times in minutes. Unset or blank values fall
 * back to the approved defaults; parsed values are deduplicated and sorted
 * from the longest lead time to the shortest.
 */
function meetingReminderIntervals() {
  return z
    .string()
    .optional()
    .transform((value, context) => {
      if (value === undefined || value.trim() === "") {
        return [...DEFAULT_MEETING_REMINDER_INTERVALS_MINUTES];
      }

      const parts = value
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean);

      if (parts.length === 0) {
        context.addIssue({
          code: "custom",
          message:
            "MEETING_REMINDER_INTERVALS_MINUTES must include at least one interval",
        });
        return z.NEVER;
      }

      const intervals: number[] = [];
      for (const part of parts) {
        if (!/^\d+$/.test(part)) {
          context.addIssue({
            code: "custom",
            message:
              "MEETING_REMINDER_INTERVALS_MINUTES must be a comma-separated list of positive integers",
          });
          return z.NEVER;
        }

        const minutes = Number(part);
        if (
          !Number.isSafeInteger(minutes) ||
          minutes < MEETING_REMINDER_MIN_INTERVAL_MINUTES ||
          minutes > MEETING_REMINDER_MAX_INTERVAL_MINUTES
        ) {
          context.addIssue({
            code: "custom",
            message: `MEETING_REMINDER_INTERVALS_MINUTES entries must be between ${MEETING_REMINDER_MIN_INTERVAL_MINUTES} and ${MEETING_REMINDER_MAX_INTERVAL_MINUTES} minutes`,
          });
          return z.NEVER;
        }

        intervals.push(minutes);
      }

      return [...new Set(intervals)].sort((left, right) => right - left);
    });
}

function meetingReminderCronSchedule() {
  return z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? undefined : value,
    z
      .string()
      .trim()
      .default(MEETING_REMINDER_DEFAULT_CRON_SCHEDULE)
      .refine(
        (value) => cron.validate(value),
        "MEETING_REMINDER_CRON_SCHEDULE must be a valid cron expression",
      ),
  );
}

const baseEnvSchema = z.object({
  // ---------------------------------------------------------------------------
  // Core runtime (required)
  // ---------------------------------------------------------------------------
  MONGODB_URI: requiredString("MONGODB_URI").refine(
    (value) => /^mongodb(\+srv)?:\/\//.test(value),
    "MONGODB_URI must start with mongodb:// or mongodb+srv://",
  ),
  DB_NAME: requiredString("DB_NAME"),
  JWT_SECRET: requiredString("JWT_SECRET"),

  // ---------------------------------------------------------------------------
  // Server and security (optional, with defaults applied at the call site)
  // ---------------------------------------------------------------------------
  NODE_ENV: z.preprocess(
    (value) => (typeof value === "string" ? value.trim() : value),
    z
      .enum(["development", "test", "production"], {
        error: "NODE_ENV must be development, test, or production",
      })
      .default("development"),
  ),
  PORT: optionalIntegerString("PORT", 1, 65_535).default("5000"),
  JWT_EXPIRES_IN: optionalString("JWT_EXPIRES_IN"),
  FRONTEND_URL: optionalString("FRONTEND_URL"),
  FRONTEND_BASE_PATH: optionalString("FRONTEND_BASE_PATH"),
  BASE_PATH: optionalString("BASE_PATH"),
  AUTH_COOKIE_DOMAIN: optionalString("AUTH_COOKIE_DOMAIN"),
  TRUST_PROXY: optionalString("TRUST_PROXY"),
  PUBLIC_API_URL: optionalString("PUBLIC_API_URL"),
  CLOUDINARY_URL: optionalString("CLOUDINARY_URL"),
  CRON_SECRET: optionalString("CRON_SECRET"),

  // ---------------------------------------------------------------------------
  // Mailjet
  // ---------------------------------------------------------------------------
  MAILJET_API_KEY: optionalString("MAILJET_API_KEY"),
  MAILJET_SECRET_KEY: optionalString("MAILJET_SECRET_KEY"),
  MAILJET_API_SECRET: optionalString("MAILJET_API_SECRET"),
  MAILJET_SENDER_EMAIL: optionalString("MAILJET_SENDER_EMAIL"),
  MAILJET_SENDER_NAME: optionalString("MAILJET_SENDER_NAME"),
  MAILJET_DRY_RUN: optionalLowercaseEnum("MAILJET_DRY_RUN", ["true", "false"]),

  // ---------------------------------------------------------------------------
  // Meeting reminders
  // ---------------------------------------------------------------------------
  MEETING_REMINDER_INTERVALS_MINUTES: meetingReminderIntervals(),
  MEETING_REMINDER_CRON_SCHEDULE: meetingReminderCronSchedule(),
  MEETING_REMINDER_POLL_MS: optionalIntegerString(
    "MEETING_REMINDER_POLL_MS",
    1_000,
    3_600_000,
  ),
  MEETING_REMINDER_TIMEZONE: optionalString("MEETING_REMINDER_TIMEZONE").refine(
    (value) => {
      if (value === undefined) return true;
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: value }).format(
          new Date(),
        );
        return true;
      } catch {
        return false;
      }
    },
    "MEETING_REMINDER_TIMEZONE must be a valid IANA timezone",
  ),
  MEETING_REMINDER_MAX_ATTEMPTS: optionalIntegerString(
    "MEETING_REMINDER_MAX_ATTEMPTS",
    1,
    10,
  ),
  MEETING_REMINDER_LEASE_MS: optionalIntegerString(
    "MEETING_REMINDER_LEASE_MS",
    15_000,
    3_600_000,
  ),
  MEETING_REMINDER_RETRY_BASE_MS: optionalIntegerString(
    "MEETING_REMINDER_RETRY_BASE_MS",
    1_000,
    3_600_000,
  ),
  MEETING_REMINDER_RETRY_CAP_MS: optionalIntegerString(
    "MEETING_REMINDER_RETRY_CAP_MS",
    1_000,
    86_400_000,
  ),
  // ---------------------------------------------------------------------------
  // Meeting calendar invites
  // ---------------------------------------------------------------------------
  MEETING_CALENDAR_INVITES_ENABLED: optionalLowercaseEnum(
    "MEETING_CALENDAR_INVITES_ENABLED",
    ["true", "false"],
  ),
  MEETINGS_HIGHLIGHTED_USER_IDS: optionalString(
    "MEETINGS_HIGHLIGHTED_USER_IDS",
  ).refine((value) => {
    if (value === undefined) return true;
    const entries = value
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    return (
      entries.length > 0 &&
      entries.every((entry) => /^[a-f\d]{24}$/i.test(entry))
    );
  }, "MEETINGS_HIGHLIGHTED_USER_IDS must be comma-separated 24-character MongoDB user IDs"),

  // ---------------------------------------------------------------------------
  // Password reset
  // ---------------------------------------------------------------------------
  PASSWORD_RESET_TOKEN_TTL_MINUTES: optionalIntegerString(
    "PASSWORD_RESET_TOKEN_TTL_MINUTES",
    1,
    1_440,
  ),
  PASSWORD_RESET_MIN_RESPONSE_MS: optionalIntegerString(
    "PASSWORD_RESET_MIN_RESPONSE_MS",
    0,
    60_000,
  ),

  // ---------------------------------------------------------------------------
  // Seed scripts
  // ---------------------------------------------------------------------------
  SEED_ADMIN_EMAIL: optionalString("SEED_ADMIN_EMAIL").refine(
    (value) =>
      value === undefined || z.string().email().safeParse(value).success,
    "SEED_ADMIN_EMAIL must be a valid email address",
  ),
  SEED_ADMIN_PASSWORD: optionalString("SEED_ADMIN_PASSWORD"),
  SEED_DOSEN_EMAIL: optionalString("SEED_DOSEN_EMAIL").refine(
    (value) =>
      value === undefined || z.string().email().safeParse(value).success,
    "SEED_DOSEN_EMAIL must be a valid email address",
  ),
  SEED_DOSEN_PASSWORD: optionalString("SEED_DOSEN_PASSWORD"),
  SEED_ALUMNI_PASSWORD: optionalString("SEED_ALUMNI_PASSWORD"),
  UNDERGRADUATE_SEED_PHOTO_PATH: optionalString(
    "UNDERGRADUATE_SEED_PHOTO_PATH",
  ),
});

const MIN_CRON_SECRET_LENGTH = 16;

/**
 * Production-only requirements that cannot be expressed as a simple field
 * rule. Keeping them in the schema means a single validated `env` object is
 * the source of truth, and an invalid production configuration fails at
 * import time (before any server or database code runs).
 */
function validateProductionRules(
  value: z.infer<typeof baseEnvSchema>,
  context: z.RefinementCtx,
): void {
  if (value.NODE_ENV !== "production") return;

  if (!value.AUTH_COOKIE_DOMAIN) {
    context.addIssue({
      code: "custom",
      path: ["AUTH_COOKIE_DOMAIN"],
      message: "AUTH_COOKIE_DOMAIN is required in production",
    });
  }

  if (!value.CRON_SECRET) {
    context.addIssue({
      code: "custom",
      path: ["CRON_SECRET"],
      message: "CRON_SECRET is required in production",
    });
  } else if (value.CRON_SECRET.length < MIN_CRON_SECRET_LENGTH) {
    context.addIssue({
      code: "custom",
      path: ["CRON_SECRET"],
      message: `CRON_SECRET must be at least ${MIN_CRON_SECRET_LENGTH} characters in production`,
    });
  }

  if (value.MAILJET_DRY_RUN === "true") {
    context.addIssue({
      code: "custom",
      path: ["MAILJET_DRY_RUN"],
      message: "MAILJET_DRY_RUN must not be true in production",
    });
  }
}

export const envSchema = baseEnvSchema.superRefine(validateProductionRules);

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues;
  const variables = [
    ...new Set(
      issues.map((issue) =>
        issue.path.length > 0 ? issue.path.join(".") : "(root)",
      ),
    ),
  ];

  console.error("[env] Invalid environment configuration.");
  for (const issue of issues) {
    const name = issue.path.length > 0 ? issue.path.join(".") : "(root)";
    console.error(`  - ${name}: ${issue.message}`);
  }
  console.error(`[env] Fix these variables: ${variables.join(", ")}`);
  process.exit(1);
}

/**
 * Existing unit tests exercise configuration by temporarily mutating
 * `process.env` (for example TRUST_PROXY or CRON_SECRET). Production and
 * development keep the immutable validated snapshot; only the test
 * environment observes those later mutations so the startup guarantees are
 * still enforced before any test runs.
 */
const startupKeys = new Set(Object.keys(process.env));
const testAwareEnv = new Proxy(parsed.data, {
  get(target, property, receiver) {
    if (typeof property !== "string") {
      return Reflect.get(target, property, receiver);
    }
    if (Object.prototype.hasOwnProperty.call(process.env, property)) {
      return process.env[property];
    }
    if (startupKeys.has(property)) {
      // The variable existed at startup and a test deleted it. Tests must see
      // the deletion instead of falling back to the validated snapshot.
      return undefined;
    }
    return Reflect.get(target, property, receiver);
  },
});

export const env = parsed.data.NODE_ENV === "test" ? testAwareEnv : parsed.data;

export type Env = typeof env;
