import { randomBytes } from "node:crypto";
import { hostname } from "node:os";
import { ObjectId } from "mongodb";

import {
  readMeetingReminderConfig,
  type MeetingReminderRuntimeConfig,
} from "../../config/meeting-reminders.js";
import { meetingUsesCalendarInvites } from "../../config/meeting-invites.js";
import { findMeetingById } from "../meetings/meeting.repository.js";
import type { Meeting } from "../meetings/meeting.types.js";
import { EmailMeetingReminderChannel } from "./channels/email.js";
import type {
  MeetingReminderChannelAdapter,
  MeetingReminderSendResult,
} from "./meeting-reminder.channel.js";
import {
  MEETING_REMINDER_GRACE_MINUTES,
  MINUTE_MS,
} from "./meeting-reminder.constants.js";
import {
  cancelPendingRemindersForIneligibleRecipients,
  cancelPendingRemindersForIntervalsNotIn,
  cancelStalePendingReminders,
  claimReminderDelivery,
  expireSendingReminderLeases,
  findDueReminderDeliveries,
  findMeetingsForRemindersByIds,
  findPendingReminderDeliveries,
  findUpcomingReminderMeetings,
  insertReminderDeliveryIfAbsent,
  markPendingFirstAttemptsMissed,
  markPendingReminderStatus,
  markReminderRetry,
  markReminderSent,
  markReminderTerminal,
  reviveCancelledReminderDelivery,
} from "./meeting-reminder.repository.js";
import {
  meetingReminderUserIds,
  resolveEligibleReminderRecipient,
  resolveMeetingOrganizerContact,
  resolveMeetingOrganizerName,
  resolveMeetingPrimaryPicNames,
  resolveMeetingReminderRecipients,
} from "./meeting-reminder.recipients.js";
import type {
  MeetingReminderCycleSummary,
  MeetingReminderDelivery,
  MeetingReminderDeliveryKey,
  MeetingReminderFailureReason,
  MeetingReminderRecipient,
} from "./meeting-reminder.types.js";

const MAX_MEETINGS_PER_CYCLE = 200;
const MAX_DELIVERIES_PER_CYCLE = 200;
const CLEANUP_BATCH_SIZE = 200;
const MAX_CLEANUP_BATCHES = 5;

export type MeetingReminderLogger = Pick<Console, "info" | "warn" | "error">;

export interface RunMeetingReminderCycleOptions {
  now?: Date;
  config?: MeetingReminderRuntimeConfig;
  instanceId?: string;
  adapter?: MeetingReminderChannelAdapter;
  logger?: MeetingReminderLogger;
}

interface ReconcileContext {
  now: Date;
  config: MeetingReminderRuntimeConfig;
  logger: MeetingReminderLogger;
  summary: MeetingReminderCycleSummary;
}

interface DispatchContext extends ReconcileContext {
  instanceId: string;
  adapter: MeetingReminderChannelAdapter;
}

function emptySummary(): MeetingReminderCycleSummary {
  return {
    scannedMeetings: 0,
    createdDeliveries: 0,
    revivedDeliveries: 0,
    cancelledDeliveries: 0,
    sent: 0,
    retried: 0,
    failed: 0,
    unknown: 0,
    missed: 0,
  };
}

export function createMeetingReminderInstanceId(): string {
  return `${hostname()}:${process.pid}:${randomBytes(4).toString("hex")}`;
}

export function computeScheduledFor(
  startAt: Date,
  intervalMinutes: number,
): Date {
  return new Date(startAt.getTime() - intervalMinutes * MINUTE_MS);
}

export function getReminderGraceMinutes(intervalMinutes: number): number {
  const approvedGrace = MEETING_REMINDER_GRACE_MINUTES[intervalMinutes];
  if (approvedGrace !== undefined) return approvedGrace;

  // Custom .env intervals use a proportional grace window: a third of the
  // lead time, clamped between 2 and 60 minutes.
  return Math.min(60, Math.max(2, Math.floor(intervalMinutes / 3)));
}

export function isInitialReminderWindowOpen(options: {
  now: Date;
  startAt: Date;
  scheduledFor: Date;
  intervalMinutes: number;
}): boolean {
  const graceMs = getReminderGraceMinutes(options.intervalMinutes) * MINUTE_MS;
  return (
    options.now.getTime() < options.startAt.getTime() &&
    options.now.getTime() <= options.scheduledFor.getTime() + graceMs
  );
}

export function nextRetryDelayMs(
  attempts: number,
  config: MeetingReminderRuntimeConfig,
): number {
  const exponent = Math.max(0, attempts - 1);
  return Math.min(config.retryBaseMs * 2 ** exponent, config.retryCapMs);
}

function failureReason(
  result: MeetingReminderSendResult,
): MeetingReminderFailureReason {
  return result.reason ?? "provider_error";
}

function activeLogger(logger?: MeetingReminderLogger): MeetingReminderLogger {
  return logger ?? console;
}

export function meetingReminderHorizonEnd(
  now: Date,
  config: MeetingReminderRuntimeConfig,
): Date {
  const longestInterval = Math.max(...config.intervals);
  const intervalMs = longestInterval * MINUTE_MS;
  const graceMs = getReminderGraceMinutes(longestInterval) * MINUTE_MS;
  return new Date(now.getTime() + intervalMs + graceMs + config.pollMs);
}

function buildDeliveryKey(
  meeting: Meeting,
  intervalMinutes: number,
  recipient: MeetingReminderRecipient,
  scheduledFor: Date,
): MeetingReminderDeliveryKey | null {
  if (!meeting._id) return null;
  return {
    meetingId: meeting._id,
    meetingStartAt: meeting.startAt,
    intervalMinutes,
    recipientKind: "USER",
    recipientId: recipient.userId,
    scheduledFor,
  };
}

async function reconcileMeetingDeliveries(
  meeting: Meeting,
  context: ReconcileContext,
): Promise<void> {
  const { now, config, logger, summary } = context;

  // A single meeting that gets a calendar invite needs no reminder emails:
  // the invite sent at creation is its only email, and the calendar app
  // reminds people before it starts. Recurring series still get reminders.
  if (meetingUsesCalendarInvites(meeting)) {
    summary.cancelledDeliveries += await cancelPendingRemindersForIntervalsNotIn({
      meetingId: meeting._id,
      intervals: [],
      now,
    });
    return;
  }

  const recipients = await resolveMeetingReminderRecipients(meeting);

  summary.cancelledDeliveries += await cancelStalePendingReminders({
    meetingId: meeting._id,
    currentStartAt: meeting.startAt,
    now,
  });
  summary.cancelledDeliveries += await cancelPendingRemindersForIntervalsNotIn({
    meetingId: meeting._id,
    intervals: config.intervals,
    now,
  });
  summary.cancelledDeliveries +=
    await cancelPendingRemindersForIneligibleRecipients({
      meetingId: meeting._id,
      eligibleRecipientIds: recipients.map((recipient) => recipient.userId),
      now,
    });

  if (recipients.length === 0) return;

  const createdBefore = summary.createdDeliveries;
  const revivedBefore = summary.revivedDeliveries;

  for (const intervalMinutes of config.intervals) {
    const scheduledFor = computeScheduledFor(meeting.startAt, intervalMinutes);
    const graceMs = getReminderGraceMinutes(intervalMinutes) * MINUTE_MS;
    const windowOpen = isInitialReminderWindowOpen({
      now,
      startAt: meeting.startAt,
      scheduledFor,
      intervalMinutes,
    });
    const desiredStatus: "pending" | "missed" = windowOpen
      ? "pending"
      : "missed";

    for (const recipient of recipients) {
      const key = buildDeliveryKey(
        meeting,
        intervalMinutes,
        recipient,
        scheduledFor,
      );
      if (!key) continue;

      const inserted = await insertReminderDeliveryIfAbsent(
        key,
        desiredStatus,
        now,
      );
      if (inserted.created) {
        summary.createdDeliveries += 1;
        continue;
      }

      if (
        inserted.delivery.status === "cancelled" &&
        inserted.delivery.meetingStartAt.getTime() ===
          meeting.startAt.getTime() &&
        windowOpen
      ) {
        if (await reviveCancelledReminderDelivery(key, now)) {
          summary.revivedDeliveries += 1;
        }
      }
    }

    summary.missed += await markPendingFirstAttemptsMissed({
      meetingId: meeting._id,
      intervalMinutes,
      cutoff: new Date(now.getTime() - graceMs),
      now,
    });
  }

  if (
    summary.createdDeliveries > createdBefore ||
    summary.revivedDeliveries > revivedBefore
  ) {
    logger.info("Meeting reminder deliveries reconciled", {
      meetingId: meeting._id?.toString() ?? null,
      recipientCount: recipients.length,
      intervals: config.intervals,
    });
  }
}

function safeDeliveryLogContext(
  delivery: MeetingReminderDelivery,
  extra: Record<string, unknown> = {},
) {
  return {
    deliveryId: delivery._id?.toString() ?? null,
    meetingId: delivery.meetingId.toString(),
    recipientUserId: delivery.recipientId,
    intervalMinutes: delivery.intervalMinutes,
    attempts: delivery.attempts,
    ...extra,
  };
}

async function cancelClaimedDelivery(
  delivery: MeetingReminderDelivery,
  context: DispatchContext,
  status: "cancelled" | "missed",
): Promise<void> {
  if (!delivery._id) return;
  await markReminderTerminal({
    id: delivery._id,
    leaseOwner: context.instanceId,
    now: context.now,
    status,
    reason: null,
  });
  if (status === "cancelled") context.summary.cancelledDeliveries += 1;
  else context.summary.missed += 1;
}

async function dispatchDelivery(
  delivery: MeetingReminderDelivery,
  context: DispatchContext,
): Promise<void> {
  const { now, config, logger, summary } = context;

  const meeting = await findMeetingById(delivery.meetingId.toString());
  if (!meeting || meeting.cancelledAt || meetingUsesCalendarInvites(meeting)) {
    await markPendingReminderStatus({
      id: delivery._id,
      now,
      status: "cancelled",
    });
    summary.cancelledDeliveries += 1;
    return;
  }

  if (meeting.startAt.getTime() !== delivery.meetingStartAt.getTime()) {
    await markPendingReminderStatus({
      id: delivery._id,
      now,
      status: "cancelled",
    });
    summary.cancelledDeliveries += 1;
    return;
  }

  if (now.getTime() >= meeting.startAt.getTime()) {
    await markPendingReminderStatus({
      id: delivery._id,
      now,
      status: "missed",
    });
    summary.missed += 1;
    return;
  }

  const recipient = await resolveEligibleReminderRecipient(
    meeting,
    delivery.recipientId,
  );
  if (!recipient) {
    await markPendingReminderStatus({
      id: delivery._id,
      now,
      status: "cancelled",
    });
    summary.cancelledDeliveries += 1;
    return;
  }

  const organizerName = await resolveMeetingOrganizerName(meeting);

  const claimed = await claimReminderDelivery({
    id: delivery._id,
    leaseOwner: context.instanceId,
    now,
    leaseMs: config.leaseMs,
    maxAttempts: config.maxAttempts,
  });
  if (!claimed) return;

  const freshMeeting = await findMeetingById(claimed.meetingId.toString());
  if (
    !freshMeeting ||
    freshMeeting.cancelledAt ||
    freshMeeting.startAt.getTime() !== claimed.meetingStartAt.getTime()
  ) {
    await cancelClaimedDelivery(claimed, context, "cancelled");
    return;
  }

  if (now.getTime() >= freshMeeting.startAt.getTime()) {
    await cancelClaimedDelivery(claimed, context, "missed");
    return;
  }

  const freshRecipient = await resolveEligibleReminderRecipient(
    freshMeeting,
    claimed.recipientId,
  );
  if (!freshRecipient) {
    await cancelClaimedDelivery(claimed, context, "cancelled");
    return;
  }

  let result: MeetingReminderSendResult;
  try {
    const [primaryPicNames, organizer, calendarRecipients] = await Promise.all([
      resolveMeetingPrimaryPicNames(freshMeeting),
      resolveMeetingOrganizerContact(freshMeeting),
      resolveMeetingReminderRecipients(freshMeeting),
    ]);
    result = await context.adapter.send({
      meeting: freshMeeting,
      recipient: freshRecipient,
      organizerName,
      ...(organizer.email ? { organizerEmail: organizer.email } : {}),
      attendees: calendarRecipients.map((entry) => ({
        email: entry.email,
        name: entry.displayName,
      })),
      primaryPicNames,
      timezone: config.timezone,
      intervalMinutes: claimed.intervalMinutes,
    });
  } catch {
    if (claimed._id) {
      const marked = await markReminderTerminal({
        id: claimed._id,
        leaseOwner: context.instanceId,
        now,
        status: "unknown",
        reason: "connection_failed",
      });
      if (marked) summary.unknown += 1;
      logger.error(
        "Meeting reminder send outcome unknown",
        safeDeliveryLogContext(claimed, { reason: "connection_failed" }),
      );
    }
    return;
  }

  if (result.disposition === "accepted") {
    if (!claimed._id) return;
    const persisted = await markReminderSent({
      id: claimed._id,
      leaseOwner: context.instanceId,
      now,
      provider: result.provider,
      providerMessageId: result.providerMessageId,
    });
    if (persisted) {
      summary.sent += 1;
      logger.info(
        "Meeting reminder accepted by provider",
        safeDeliveryLogContext(claimed, {
          provider: result.provider,
          providerMessageId: result.providerMessageId ?? null,
        }),
      );
    } else {
      logger.error(
        "Meeting reminder acceptance could not be persisted",
        safeDeliveryLogContext(claimed, { provider: result.provider }),
      );
    }
    return;
  }

  const reason = failureReason(result);

  if (
    result.disposition === "retryable" &&
    claimed.attempts < config.maxAttempts &&
    claimed._id
  ) {
    const nextAttemptAt = new Date(
      now.getTime() + nextRetryDelayMs(claimed.attempts, config),
    );
    if (nextAttemptAt.getTime() < freshMeeting.startAt.getTime()) {
      const retried = await markReminderRetry({
        id: claimed._id,
        leaseOwner: context.instanceId,
        now,
        nextAttemptAt,
        reason,
      });
      if (retried) {
        summary.retried += 1;
        logger.warn(
          "Meeting reminder retry scheduled",
          safeDeliveryLogContext(claimed, {
            provider: result.provider,
            httpStatus: result.httpStatus ?? null,
            reason,
            nextAttemptAt: nextAttemptAt.toISOString(),
          }),
        );
      }
      return;
    }
  }

  const terminalStatus =
    result.disposition === "ambiguous" ? "unknown" : "failed";
  if (claimed._id) {
    const marked = await markReminderTerminal({
      id: claimed._id,
      leaseOwner: context.instanceId,
      now,
      status: terminalStatus,
      reason,
    });
    if (marked) {
      if (terminalStatus === "unknown") summary.unknown += 1;
      else summary.failed += 1;
    }
  }

  logger.error(
    terminalStatus === "unknown"
      ? "Meeting reminder delivery outcome unknown"
      : "Meeting reminder delivery failed",
    safeDeliveryLogContext(claimed, {
      provider: result.provider,
      httpStatus: result.httpStatus ?? null,
      reason,
      disposition: result.disposition,
    }),
  );
}

export async function cleanupObsoleteDeliveries(options: {
  now: Date;
  config: MeetingReminderRuntimeConfig;
  logger?: MeetingReminderLogger;
}): Promise<{
  cancelled: number;
  missed: number;
  unknown: number;
}> {
  const logger = activeLogger(options.logger);
  const unknown = await expireSendingReminderLeases(options.now);
  if (unknown > 0) {
    logger.warn("Meeting reminder leases expired without a final state", {
      count: unknown,
    });
  }

  let cancelled = 0;
  let missed = 0;
  let afterId: MeetingReminderDelivery["_id"] | undefined;

  for (let batch = 0; batch < MAX_CLEANUP_BATCHES; batch += 1) {
    const pending = await findPendingReminderDeliveries({
      limit: CLEANUP_BATCH_SIZE,
      afterId,
    });
    if (pending.length === 0) break;

    afterId = pending[pending.length - 1]?._id;
    const meetingIds = [
      ...new Set(pending.map((delivery) => delivery.meetingId.toString())),
    ].map((id) => new ObjectId(id));
    const meetings = await findMeetingsForRemindersByIds(meetingIds);
    const meetingById = new Map(
      meetings.map((meeting) => [meeting._id?.toString() ?? "", meeting]),
    );
    const configuredIntervals = new Set<number>(options.config.intervals);

    for (const delivery of pending) {
      const meeting = meetingById.get(delivery.meetingId.toString());
      let status: "cancelled" | "missed" | null = null;

      if (!meeting || meeting.cancelledAt) {
        status = "cancelled";
      } else if (
        meeting.startAt.getTime() !== delivery.meetingStartAt.getTime()
      ) {
        status = "cancelled";
      } else if (!configuredIntervals.has(delivery.intervalMinutes)) {
        status = "cancelled";
      } else if (options.now.getTime() >= meeting.startAt.getTime()) {
        status = "missed";
      }

      if (!status) continue;

      const freshMeeting = await findMeetingById(delivery.meetingId.toString());
      if (!freshMeeting || freshMeeting.cancelledAt) {
        status = "cancelled";
      } else if (
        freshMeeting.startAt.getTime() !== delivery.meetingStartAt.getTime()
      ) {
        status = "cancelled";
      } else if (!configuredIntervals.has(delivery.intervalMinutes)) {
        status = "cancelled";
      } else if (options.now.getTime() >= freshMeeting.startAt.getTime()) {
        status = "missed";
      } else {
        continue;
      }

      const changed = await markPendingReminderStatus({
        id: delivery._id,
        now: options.now,
        status,
      });
      if (changed && status === "cancelled") cancelled += 1;
      if (changed && status === "missed") missed += 1;
    }
  }

  return { cancelled, missed, unknown };
}

export async function runMeetingReminderCycle(
  options: RunMeetingReminderCycleOptions = {},
): Promise<MeetingReminderCycleSummary> {
  const now = options.now ?? new Date();
  const config = options.config ?? readMeetingReminderConfig();
  const logger = activeLogger(options.logger);
  const summary = emptySummary();

  const adapter = options.adapter ?? new EmailMeetingReminderChannel();

  const instanceId = options.instanceId ?? createMeetingReminderInstanceId();

  if (!adapter.isConfigured) {
    logger.warn("Meeting reminder email is not configured; cleanup only", {
      provider: adapter.name,
    });
    const cleanup = await cleanupObsoleteDeliveries({
      now,
      config,
      logger,
    });
    summary.cancelledDeliveries += cleanup.cancelled;
    summary.missed += cleanup.missed;
    summary.unknown += cleanup.unknown;
    return summary;
  }

  const meetings = await findUpcomingReminderMeetings({
    now,
    horizonEnd: meetingReminderHorizonEnd(now, config),
    limit: MAX_MEETINGS_PER_CYCLE,
  });

  summary.scannedMeetings = meetings.length;
  const reconcileContext: ReconcileContext = {
    now,
    config,
    logger,
    summary,
  };

  for (const meeting of meetings) {
    await reconcileMeetingDeliveries(meeting, reconcileContext);
  }

  const due = await findDueReminderDeliveries(now, MAX_DELIVERIES_PER_CYCLE);
  const dispatchContext: DispatchContext = {
    ...reconcileContext,
    instanceId,
    adapter,
  };

  for (const delivery of due) {
    await dispatchDelivery(delivery, dispatchContext);
  }

  const cleanup = await cleanupObsoleteDeliveries({
    now,
    config,
    logger,
  });
  summary.cancelledDeliveries += cleanup.cancelled;
  summary.missed += cleanup.missed;
  summary.unknown += cleanup.unknown;

  if (
    summary.createdDeliveries > 0 ||
    summary.sent > 0 ||
    summary.retried > 0 ||
    summary.failed > 0 ||
    summary.unknown > 0 ||
    summary.cancelledDeliveries > 0 ||
    summary.missed > 0
  ) {
    logger.info("Meeting reminder cycle completed", { ...summary });
  }

  return summary;
}

export function reminderRecipientUserIds(meeting: Meeting): string[] {
  return meetingReminderUserIds(meeting).map((id) => id.toString());
}

export { classifyProviderFailure as classifyReminderFailure } from "./meeting-reminder.channel.js";
