import { describe, expect, it } from "vitest";

import { envSchema } from "../src/config/env.js";

const required = {
  MONGODB_URI: "mongodb://127.0.0.1:27017",
  DB_NAME: "rams_platform_dev",
  JWT_SECRET: "a-very-long-jwt-secret-value",
};

const completeProductionEnv = {
  ...required,
  NODE_ENV: "production",
  AUTH_COOKIE_DOMAIN: ".rams.co.id",
  CRON_SECRET: "a-very-long-cron-secret",
};

function issueVariables(input: Record<string, unknown>) {
  const result = envSchema.safeParse(input);
  if (result.success) return [];
  return result.error.issues.map((issue) => issue.path.join("."));
}

describe("environment schema", () => {
  it("defaults NODE_ENV to development and PORT to 5000", () => {
    const parsed = envSchema.safeParse(required);

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.NODE_ENV).toBe("development");
    expect(parsed.data.PORT).toBe("5000");
  });

  it("rejects blank required strings instead of using a fallback", () => {
    expect(issueVariables({ ...required, MONGODB_URI: "   " })).toContain(
      "MONGODB_URI",
    );
    expect(issueVariables({ ...required, JWT_SECRET: "" })).toContain(
      "JWT_SECRET",
    );
    expect(
      issueVariables({
        DB_NAME: required.DB_NAME,
        JWT_SECRET: required.JWT_SECRET,
      }),
    ).toContain("MONGODB_URI");
  });

  it("rejects an empty optional variable when it is set", () => {
    expect(issueVariables({ ...required, AUTH_COOKIE_DOMAIN: "" })).toContain(
      "AUTH_COOKIE_DOMAIN",
    );
  });

  it("does not require production-only variables outside production", () => {
    expect(issueVariables({ ...required, NODE_ENV: "test" })).toEqual([]);
  });

  it("requires the production cookie domain and cron secret", () => {
    const variables = issueVariables({
      ...required,
      NODE_ENV: "production",
      CRON_SECRET: "",
    });

    expect(variables).toContain("AUTH_COOKIE_DOMAIN");
    expect(variables).toContain("CRON_SECRET");
  });

  it("rejects a CRON_SECRET shorter than 16 characters in production", () => {
    expect(
      issueVariables({ ...completeProductionEnv, CRON_SECRET: "short-secret" }),
    ).toContain("CRON_SECRET");
  });

  it("rejects MAILJET_DRY_RUN=true in production", () => {
    expect(
      issueVariables({ ...completeProductionEnv, MAILJET_DRY_RUN: " TRUE " }),
    ).toContain("MAILJET_DRY_RUN");
  });

  it("accepts a complete production environment", () => {
    expect(
      issueVariables({ ...completeProductionEnv, MAILJET_DRY_RUN: "false" }),
    ).toEqual([]);
  });

  it("defaults reminder intervals and cron cadence", () => {
    const parsed = envSchema.safeParse(required);

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.MEETING_REMINDER_INTERVALS_MINUTES).toEqual([
      1440, 60, 15,
    ]);
    expect(parsed.data.MEETING_REMINDER_CRON_SCHEDULE).toBe("* * * * *");
  });

  it("parses, deduplicates, and sorts custom reminder intervals", () => {
    const parsed = envSchema.safeParse({
      ...required,
      MEETING_REMINDER_INTERVALS_MINUTES: "5, 30, 30, 1440",
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.MEETING_REMINDER_INTERVALS_MINUTES).toEqual([
      1440, 30, 5,
    ]);
  });

  it("treats a blank reminder interval list as the default", () => {
    const parsed = envSchema.safeParse({
      ...required,
      MEETING_REMINDER_INTERVALS_MINUTES: "   ",
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.MEETING_REMINDER_INTERVALS_MINUTES).toEqual([
      1440, 60, 15,
    ]);
  });

  it("rejects invalid reminder intervals and cron schedules", () => {
    for (const invalid of ["0", "abc", ",", "10081"]) {
      expect(
        issueVariables({
          ...required,
          MEETING_REMINDER_INTERVALS_MINUTES: invalid,
        }),
      ).toContain("MEETING_REMINDER_INTERVALS_MINUTES");
    }

    expect(
      issueVariables({
        ...required,
        MEETING_REMINDER_CRON_SCHEDULE: "not a cron expression",
      }),
    ).toContain("MEETING_REMINDER_CRON_SCHEDULE");
  });
});
