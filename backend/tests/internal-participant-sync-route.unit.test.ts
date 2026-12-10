import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  runInternalParticipantSync: vi.fn(),
}));

vi.mock("../src/scripts/internal-participant-sync.js", () => ({
  runInternalParticipantSync: mocks.runInternalParticipantSync,
}));

import { syncInternalParticipantsController } from "../src/modules/users/user.controller.js";
import userRouter from "../src/modules/users/user.routes.js";

function createResponse() {
  const state = {
    statusCode: 200,
    body: undefined as unknown,
    headers: {} as Record<string, string>,
  };
  const res = {
    setHeader: vi.fn((key: string, value: string) => {
      state.headers[key] = value;
      return res;
    }),
    status: vi.fn((code: number) => {
      state.statusCode = code;
      return res;
    }),
    json: vi.fn((body: unknown) => {
      state.body = body;
      return res;
    }),
  } as unknown as Response;
  return { res, state };
}

beforeEach(() => {
  mocks.runInternalParticipantSync.mockReset();
});

describe("sync internal participants endpoint", () => {
  it("registers an admin-only POST route", () => {
    const stack = (
      userRouter as unknown as {
        stack: Array<{
          route?: { path: string; methods: Record<string, boolean>; stack: unknown[] };
        }>;
      }
    ).stack;
    const layer = stack.find(
      (entry) => entry.route?.path === "/sync-internal-participants",
    );

    expect(layer?.route?.methods.post).toBe(true);
    expect(layer?.route?.stack).toHaveLength(3);
  });

  it("returns the sync summary and per-row changes", async () => {
    mocks.runInternalParticipantSync.mockResolvedValue({
      updated: 1,
      created: 0,
      unchanged: 11,
      dryRun: false,
      rows: [
        {
          fullName: "Putu Widhi, ST.",
          email: "rahwidhi@gmail.com",
          action: "updated",
          profileUpdated: false,
          changes: ["displayName: Putu -> Putu Widhi, ST."],
        },
      ],
    });
    const { res, state } = createResponse();

    await syncInternalParticipantsController({} as Request, res);

    expect(mocks.runInternalParticipantSync).toHaveBeenCalledWith();
    expect(state.headers["Cache-Control"]).toBe("no-store");
    expect(state.body).toEqual({
      success: true,
      data: {
        updated: 1,
        created: 0,
        unchanged: 11,
        total: 1,
        rows: [
          {
            fullName: "Putu Widhi, ST.",
            email: "rahwidhi@gmail.com",
            action: "updated",
            profileUpdated: false,
            changes: ["displayName: Putu -> Putu Widhi, ST."],
          },
        ],
      },
    });
  });

  it("returns a safe error when the sync fails", async () => {
    mocks.runInternalParticipantSync.mockRejectedValue(new Error("db down"));
    const { res, state } = createResponse();

    await syncInternalParticipantsController({} as Request, res);

    expect(state.statusCode).toBe(500);
    expect(state.body).toEqual({
      success: false,
      message: "Failed to sync internal participants",
    });
  });
});
