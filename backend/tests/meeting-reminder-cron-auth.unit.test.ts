import type { Request } from "express";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { validCronAuthorization } from "../src/modules/meeting-reminders/meeting-reminder.cron.js";

const ORIGINAL_SECRET = process.env.CRON_SECRET;
const SECRET = "test-cron-secret-123456";

function requestWith(authorization: string | undefined) {
  return {
    get: (header: string) =>
      header.toLowerCase() === "authorization" ? authorization : undefined,
  } as unknown as Request;
}

beforeEach(() => {
  process.env.CRON_SECRET = SECRET;
});

afterEach(() => {
  if (ORIGINAL_SECRET === undefined) {
    delete process.env.CRON_SECRET;
  } else {
    process.env.CRON_SECRET = ORIGINAL_SECRET;
  }
});

describe("meeting reminder cron authorization", () => {
  it("accepts the exact bearer token", () => {
    expect(validCronAuthorization(requestWith(`Bearer ${SECRET}`))).toBe(true);
  });

  it("rejects a wrong token of the same length", () => {
    const wrong = `Bearer ${"x".repeat(SECRET.length)}`;
    expect(wrong).toHaveLength(`Bearer ${SECRET}`.length);
    expect(validCronAuthorization(requestWith(wrong))).toBe(false);
  });

  it("rejects shorter and longer tokens without throwing", () => {
    expect(validCronAuthorization(requestWith("Bearer short"))).toBe(false);
    expect(
      validCronAuthorization(requestWith(`Bearer ${"x".repeat(500)}`)),
    ).toBe(false);
    expect(validCronAuthorization(requestWith(""))).toBe(false);
  });

  it("rejects missing, malformed, and wrong-scheme authorization", () => {
    expect(validCronAuthorization(requestWith(undefined))).toBe(false);
    expect(validCronAuthorization(requestWith("Basic abc"))).toBe(false);
    expect(validCronAuthorization(requestWith(SECRET))).toBe(false);
  });

  it("rejects any token when CRON_SECRET is not configured", () => {
    delete process.env.CRON_SECRET;
    expect(validCronAuthorization(requestWith(`Bearer ${SECRET}`))).toBe(false);
  });

  it("trims surrounding whitespace from the configured secret", () => {
    process.env.CRON_SECRET = `  ${SECRET}  `;
    expect(validCronAuthorization(requestWith(`Bearer ${SECRET}`))).toBe(true);
  });
});
