import { describe, expect, it, vi } from "vitest";

import { login } from "@/lib/api/auth";
import { apiRequest } from "@/lib/api/client";
import { getUserFacingError } from "@/lib/api/errors";

const SESSION_EXPIRED_MESSAGE =
  "Your session has expired. Please sign in again.";

function jsonResponse(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status });
}

function stubLoginResponse(status: number, message: string) {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(jsonResponse(status, { success: false, message })),
  );
}

async function userMessageFromLogin() {
  try {
    await login({ email: "user@example.test", password: "wrong-password" });
  } catch (error) {
    return getUserFacingError(error);
  }
  throw new Error("login unexpectedly succeeded");
}

describe("login error messages", () => {
  it("shows the backend 401 message instead of the session-expired notice", async () => {
    stubLoginResponse(401, "Invalid email or password");

    const message = await userMessageFromLogin();

    expect(message).toBe("Invalid email or password");
    expect(message).not.toBe(SESSION_EXPIRED_MESSAGE);
  });

  it("passes through a backend inactive-account message", async () => {
    stubLoginResponse(401, "This account is inactive");

    const message = await userMessageFromLogin();

    expect(message).toBe("This account is inactive");
    expect(message).not.toBe(SESSION_EXPIRED_MESSAGE);
  });

  it("surfaces the backend rate-limit message on 429", async () => {
    stubLoginResponse(429, "Too many login attempts from this address");

    const message = await userMessageFromLogin();

    expect(message).toBe("Too many login attempts from this address");
  });

  it("still shows the session-expired notice for a protected request", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(401, {
          success: false,
          message: "Authentication required",
        }),
      ),
    );

    try {
      await apiRequest("/dashboard");
    } catch (error) {
      expect(getUserFacingError(error)).toBe(SESSION_EXPIRED_MESSAGE);
      return;
    }
    throw new Error("protected request unexpectedly succeeded");
  });
});
