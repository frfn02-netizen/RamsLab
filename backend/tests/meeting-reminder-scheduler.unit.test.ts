import type { ScheduledTask, TaskContext, TaskFn, TaskOptions } from "node-cron";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readMeetingReminderConfig } from "../src/config/meeting-reminders.js";
import { MEETING_REMINDER_DEFAULT_CRON_SCHEDULE } from "../src/modules/meeting-reminders/meeting-reminder.constants.js";
import {
  isMeetingReminderCycleRunning,
  startMeetingReminderScheduler,
  stopMeetingReminderScheduler,
} from "../src/modules/meeting-reminders/meeting-reminder.scheduler.js";
import type { MeetingReminderCycleSummary } from "../src/modules/meeting-reminders/meeting-reminder.types.js";

const emptySummary = {} as MeetingReminderCycleSummary;

function makeLogger() {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

function captureSchedule() {
  const state = {
    expression: "",
    options: undefined as TaskOptions | undefined,
    handler: null as TaskFn | null,
    scheduleCalls: 0,
    stop: vi.fn(async () => {}),
  };

  const schedule = (
    expression: string,
    func: TaskFn,
    options?: TaskOptions,
  ): ScheduledTask => {
    state.expression = expression;
    state.options = options;
    state.handler = func;
    state.scheduleCalls += 1;
    return { stop: state.stop } as unknown as ScheduledTask;
  };

  return { state, schedule };
}

afterEach(async () => {
  await stopMeetingReminderScheduler();
});

describe("meeting reminder scheduler", () => {
  it("registers a one-minute job in the reminder timezone and runs the cycle", async () => {
    const { state, schedule } = captureSchedule();
    const logger = makeLogger();
    const runCycle = vi.fn(async () => emptySummary);

    startMeetingReminderScheduler({ runCycle, logger, schedule });

    expect(state.expression).toBe(MEETING_REMINDER_DEFAULT_CRON_SCHEDULE);
    expect(state.expression).toBe("* * * * *");
    expect(state.options).toMatchObject({
      name: "meeting-reminder-scheduler",
      timezone: readMeetingReminderConfig().timezone,
    });

    await state.handler!({} as TaskContext);

    expect(runCycle).toHaveBeenCalledTimes(1);
    expect(runCycle).toHaveBeenCalledWith({ logger });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("skips overlapping ticks while a cycle is still running", async () => {
    const { state, schedule } = captureSchedule();
    const logger = makeLogger();
    let releaseCycle: () => void = () => {};
    const cycleGate = new Promise<void>((resolve) => {
      releaseCycle = resolve;
    });
    const runCycle = vi.fn(() =>
      cycleGate.then(() => emptySummary),
    );

    startMeetingReminderScheduler({ runCycle, logger, schedule });

    const firstTick = state.handler!({} as TaskContext) as Promise<void>;
    const overlappingTick = state.handler!({} as TaskContext) as Promise<void>;

    await overlappingTick;

    expect(runCycle).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("previous run is still active"),
    );

    releaseCycle();
    await firstTick;
    expect(isMeetingReminderCycleRunning()).toBe(false);

    await state.handler!({} as TaskContext);
    expect(runCycle).toHaveBeenCalledTimes(2);
  });

  it("logs cycle failures and keeps accepting later ticks", async () => {
    const { state, schedule } = captureSchedule();
    const logger = makeLogger();
    const runCycle = vi
      .fn()
      .mockRejectedValueOnce(new Error("provider unavailable"))
      .mockResolvedValueOnce(emptySummary);

    startMeetingReminderScheduler({ runCycle, logger, schedule });

    await state.handler!({} as TaskContext);

    expect(logger.error).toHaveBeenCalledWith(
      "Meeting reminder cycle failed",
      expect.any(Error),
    );
    expect(isMeetingReminderCycleRunning()).toBe(false);

    await state.handler!({} as TaskContext);
    expect(runCycle).toHaveBeenCalledTimes(2);
  });

  it("stops cleanly, ignores duplicate starts, and can restart", async () => {
    const { state, schedule } = captureSchedule();
    const logger = makeLogger();
    const runCycle = vi.fn(async () => emptySummary);

    startMeetingReminderScheduler({ runCycle, logger, schedule });
    startMeetingReminderScheduler({ runCycle, logger, schedule });

    expect(state.scheduleCalls).toBe(1);
    expect(logger.warn).toHaveBeenCalledWith(
      "Meeting reminder scheduler is already running",
    );

    await stopMeetingReminderScheduler();
    expect(state.stop).toHaveBeenCalledTimes(1);

    startMeetingReminderScheduler({ runCycle, logger, schedule });
    expect(state.scheduleCalls).toBe(2);
  });

  it("honors a cron schedule overridden in the environment", () => {
    process.env.MEETING_REMINDER_CRON_SCHEDULE = "*/5 * * * *";
    try {
      const { state, schedule } = captureSchedule();
      const logger = makeLogger();
      const runCycle = vi.fn(async () => emptySummary);

      startMeetingReminderScheduler({ runCycle, logger, schedule });

      expect(state.expression).toBe("*/5 * * * *");
    } finally {
      delete process.env.MEETING_REMINDER_CRON_SCHEDULE;
    }
  });
});
