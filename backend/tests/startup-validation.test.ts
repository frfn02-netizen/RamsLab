import { describe, expect, it } from "vitest";

import { collectProductionEnvironmentIssues } from "../src/config/startup-validation.js";

const completeProductionEnv = {
  NODE_ENV: "production",
  AUTH_COOKIE_DOMAIN: ".rams.co.id",
  CRON_SECRET: "a-very-long-cron-secret",
} as NodeJS.ProcessEnv;

describe("production environment validation", () => {
  it("does not validate development or test environments", () => {
    expect(
      collectProductionEnvironmentIssues({ NODE_ENV: "development" }),
    ).toEqual([]);
    expect(collectProductionEnvironmentIssues({ NODE_ENV: "test" })).toEqual(
      [],
    );
    expect(collectProductionEnvironmentIssues({})).toEqual([]);
  });

  it("reports missing required variables in production", () => {
    expect(
      collectProductionEnvironmentIssues({
        NODE_ENV: "production",
        AUTH_COOKIE_DOMAIN: "   ",
        CRON_SECRET: "",
      }),
    ).toEqual([
      { variable: "AUTH_COOKIE_DOMAIN", reason: "missing" },
      { variable: "CRON_SECRET", reason: "missing" },
    ]);
  });

  it("rejects a CRON_SECRET shorter than 16 characters", () => {
    expect(
      collectProductionEnvironmentIssues({
        ...completeProductionEnv,
        CRON_SECRET: "short-secret",
      }),
    ).toEqual([{ variable: "CRON_SECRET", reason: "too_short" }]);
  });

  it("rejects MAILJET_DRY_RUN=true in production", () => {
    expect(
      collectProductionEnvironmentIssues({
        ...completeProductionEnv,
        MAILJET_DRY_RUN: " TRUE ",
      }),
    ).toEqual([{ variable: "MAILJET_DRY_RUN", reason: "dry_run_enabled" }]);
  });

  it("accepts a complete production environment", () => {
    expect(
      collectProductionEnvironmentIssues({
        ...completeProductionEnv,
        MAILJET_DRY_RUN: "false",
      }),
    ).toEqual([]);
  });
});
