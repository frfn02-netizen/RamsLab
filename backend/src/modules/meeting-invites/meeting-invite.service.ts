import type { ObjectId } from "mongodb";

import {
  isMeetingCalendarInvitesEnabled,
  meetingUsesCalendarInvites,
} from "../../config/meeting-invites.js";
import {
  readMeetingReminderConfig,
  type MeetingReminderRuntimeConfig,
} from "../../config/meeting-reminders.js";
import { env } from "../../config/env.js";
import { isMailjetConfigured, sendEmail } from "../../lib/mailjet.js";
import {
  calendarContentType,
  calendarFilename,
  generateMeetingCalendarIcs,
  type CalendarIcsPerson,
  type CalendarMethod,
} from "../meetings/calendar-ics.js";
import type { Meeting } from "../meetings/meeting.types.js";
import { classifyProviderFailure } from "../meeting-reminders/meeting-reminder.channel.js";
import {
  resolveMeetingOrganizerContact,
  resolveMeetingReminderRecipients,
} from "../meeting-reminders/meeting-reminder.recipients.js";
import {
  createMeetingReminderInstanceId,
  nextRetryDelayMs,
} from "../meeting-reminders/meeting-reminder.service.js";
import {
  buildInviteSnapshot,
  planInviteRow,
  type InvitePlanAction,
} from "./meeting-invite.planner.js";
import {
  applyInvitePlan,
  claimInvite,
  completeInviteClaim,
  failInviteClaim,
  findDueInvites,
  findInvitesForMeeting,
  requeueExpiredInviteLeases,
  retryInviteClaim,
} from "./meeting-invite.repository.js";
import {
  renderMeetingInviteEmail,
  type MeetingInviteEmailKind,
} from "./meeting-invite.template.js";
import type {
  MeetingCalendarInvite,
  MeetingInviteCycleSummary,
  MeetingInviteRecipient,
} from "./meeting-invite.types.js";

export type MeetingInviteLogger = Pick<Console, "info" | "warn" | "error">;

const MAX_PLAN_ROUNDS = 3;
const MAX_INVITES_PER_CYCLE = 200;

function normalizedEmail(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Records which recipients should have this meeting in their calendar. It
 * sends nothing itself: the dispatcher picks up the changed rows.
 *
 * `deleted` is set when the meeting document is already gone, so every
 * recipient gets a cancellation built from the last known details.
 */
export async function syncMeetingCalendarInvites(
  meeting: Meeting,
  options: { deleted?: boolean; now?: Date } = {},
): Promise<void> {
  if (!meeting._id || !meetingUsesCalendarInvites(meeting)) return;

  const now = options.now ?? new Date();
  // A meeting that has ended stays in calendars as it is.
  if (meeting.endAt.getTime() <= now.getTime()) return;

  const removingEveryone = Boolean(options.deleted || meeting.cancelledAt);
  const [recipients, organizerContact] = await Promise.all([
    removingEveryone ? Promise.resolve([]) : resolveMeetingReminderRecipients(meeting),
    resolveMeetingOrganizerContact(meeting),
  ]);

  const desired = new Map<string, MeetingInviteRecipient>();
  for (const recipient of recipients) {
    const email = normalizedEmail(recipient.email);
    if (!email || desired.has(email)) continue;
    desired.set(email, { email, name: recipient.displayName });
  }

  const organizer: CalendarIcsPerson | null = organizerContact.email
    ? { email: organizerContact.email, name: organizerContact.name }
    : null;
  const attendees = [...desired.values()].map((recipient) => ({
    email: recipient.email,
    name: recipient.name,
  }));
  const snapshot = buildInviteSnapshot(meeting, organizer, attendees);
  const meetingSequence = meeting.calendarSequence ?? 0;
  const meetingId = meeting._id;

  for (let round = 0; round < MAX_PLAN_ROUNDS; round += 1) {
    const existingRows = await findInvitesForMeeting(meetingId);
    const existingByEmail = new Map(
      existingRows.map((row) => [row.recipientEmail, row]),
    );
    const actions: InvitePlanAction[] = [];

    for (const recipient of desired.values()) {
      const action = planInviteRow({
        existing: existingByEmail.get(recipient.email) ?? null,
        meetingId,
        recipient,
        desiredState: "invited",
        snapshot,
        meetingSequence,
        now,
      });
      if (action) actions.push(action);
    }

    for (const row of existingRows) {
      if (desired.has(row.recipientEmail)) continue;
      const action = planInviteRow({
        existing: row,
        meetingId,
        recipient: { email: row.recipientEmail, name: row.recipientName },
        desiredState: "cancelled",
        cancelKind: removingEveryone ? "meeting_cancelled" : "recipient_removed",
        snapshot,
        meetingSequence,
        now,
      });
      if (action) actions.push(action);
    }

    let conflicted = false;
    for (const action of actions) {
      if (!(await applyInvitePlan(action))) conflicted = true;
    }
    if (!conflicted) return;
  }

  throw new Error("Meeting invite rows kept changing during sync");
}

interface DispatchContext {
  now: Date;
  config: MeetingReminderRuntimeConfig;
  instanceId: string;
  logger: MeetingInviteLogger;
  summary: MeetingInviteCycleSummary;
}

function emptySummary(): MeetingInviteCycleSummary {
  return { scanned: 0, sent: 0, skipped: 0, retried: 0, failed: 0, unknown: 0 };
}

function logContext(
  invite: MeetingCalendarInvite,
  extra: Record<string, unknown> = {},
) {
  return {
    inviteId: invite._id?.toString() ?? null,
    meetingId: invite.meetingId.toString(),
    desiredState: invite.desiredState,
    attempts: invite.attempts,
    ...extra,
  };
}

function emailKindFor(invite: MeetingCalendarInvite): MeetingInviteEmailKind {
  if (invite.desiredState === "cancelled") return "cancelled";
  return invite.sentState === "invited" ? "updated" : "new";
}

/**
 * The ORGANIZER written into the .ics. It is the RAMS sender mailbox, carrying
 * the creator's name, rather than the creator's own address: when ORGANIZER
 * is the recipient's own Google account, Gmail looks for the event in that
 * account's calendar, finds nothing, and shows "Unable to load event". With
 * the sender mailbox as ORGANIZER, the creator is listed as an ATTENDEE and
 * gets a normal invite like everyone else.
 */
export function inviteIcsOrganizer(
  organizer: CalendarIcsPerson | null,
): CalendarIcsPerson | null {
  const senderEmail = env.MAILJET_SENDER_EMAIL?.trim();
  if (!senderEmail) return organizer;
  const name = organizer?.name?.trim();
  return {
    email: senderEmail,
    name: name ? `${name} via RAMS` : env.MAILJET_SENDER_NAME?.trim() || "RAMS",
  };
}

export function buildInviteMessage(
  invite: MeetingCalendarInvite,
  timezone: string,
) {
  const meetingId = invite.meetingId.toString();
  const method: CalendarMethod =
    invite.desiredState === "invited" ? "REQUEST" : "CANCEL";
  const { snapshot } = invite;
  const ics = generateMeetingCalendarIcs({
    meeting: {
      _id: meetingId,
      title: snapshot.title,
      description: snapshot.description,
      mode: snapshot.mode,
      location: snapshot.location,
      meetingLink: snapshot.meetingLink,
      startAt: snapshot.startAt,
      endAt: snapshot.endAt,
      calendarSequence: invite.desiredSequence,
    },
    method,
    organizer: inviteIcsOrganizer(snapshot.organizer),
    // A cancellation only needs to name the person whose event is removed.
    attendees:
      method === "REQUEST"
        ? snapshot.attendees
        : [{ email: invite.recipientEmail, name: invite.recipientName }],
  });
  const email = renderMeetingInviteEmail({
    kind: emailKindFor(invite),
    cancelKind: invite.cancelKind,
    meetingId,
    snapshot,
    recipientName: invite.recipientName,
    timezone,
  });

  return {
    method,
    message: {
      to: invite.recipientEmail,
      subject: email.subject,
      text: email.text,
      html: email.html,
      attachments: [
        {
          contentType: calendarContentType(method),
          filename: calendarFilename(meetingId),
          base64Content: Buffer.from(ics, "utf8").toString("base64"),
        },
      ],
    },
  };
}

async function dispatchInvite(
  due: MeetingCalendarInvite,
  context: DispatchContext,
): Promise<void> {
  const { now, config, instanceId, logger, summary } = context;
  if (!due._id) return;

  const claimed = await claimInvite({
    id: due._id,
    leaseOwner: instanceId,
    now,
    leaseMs: config.leaseMs,
    maxAttempts: config.maxAttempts,
  });
  if (!claimed) return;
  summary.scanned += 1;

  if (claimed.snapshot.endAt.getTime() <= now.getTime()) {
    await completeInviteClaim({
      claimed,
      leaseOwner: instanceId,
      now,
      finalStatus: "skipped",
    });
    summary.skipped += 1;
    return;
  }

  const { message } = buildInviteMessage(claimed, config.timezone);

  let result: Awaited<ReturnType<typeof sendEmail>>;
  try {
    result = await sendEmail(message);
  } catch {
    result = {
      sent: false,
      status: "failed",
      provider: "mailjet",
      reason: "connection_failed",
    };
  }

  if (result.sent) {
    const outcome = await completeInviteClaim({
      claimed,
      leaseOwner: instanceId,
      now,
      finalStatus: "synced",
      delivered: {
        state: claimed.desiredState,
        sequence: claimed.desiredSequence,
        fingerprint: claimed.fingerprint,
        provider: result.provider,
        ...(result.providerMessageId
          ? { providerMessageId: result.providerMessageId }
          : {}),
      },
    });
    summary.sent += 1;
    if (outcome === "lost") {
      logger.error(
        "Meeting invite was accepted but its state could not be saved",
        logContext(claimed),
      );
    }
    return;
  }

  const reason = result.reason ?? "provider_error";
  const disposition = classifyProviderFailure({
    reason,
    httpStatus: result.httpStatus,
  });

  // Unlike reminders, an ambiguous outcome is retried: a repeated invite with
  // the same UID and SEQUENCE updates the same event, while a missing one
  // leaves the calendar wrong.
  if (disposition !== "rejected" && claimed.attempts < config.maxAttempts) {
    const nextAttemptAt = new Date(
      now.getTime() + nextRetryDelayMs(claimed.attempts, config),
    );
    if (
      await retryInviteClaim({
        claimed,
        leaseOwner: instanceId,
        now,
        nextAttemptAt,
        reason,
      })
    ) {
      summary.retried += 1;
      logger.warn(
        "Meeting invite retry scheduled",
        logContext(claimed, {
          reason,
          httpStatus: result.httpStatus ?? null,
          nextAttemptAt: nextAttemptAt.toISOString(),
        }),
      );
    }
    return;
  }

  const status = disposition === "rejected" ? "failed" : "unknown";
  const outcome = await failInviteClaim({
    claimed,
    leaseOwner: instanceId,
    now,
    status,
    reason,
  });
  if (outcome === "final") {
    if (status === "failed") summary.failed += 1;
    else summary.unknown += 1;
  }
  logger.error(
    status === "failed"
      ? "Meeting invite delivery failed"
      : "Meeting invite delivery outcome unknown",
    logContext(claimed, { reason, httpStatus: result.httpStatus ?? null }),
  );
}

export interface DispatchMeetingInvitesOptions {
  now?: Date;
  meetingId?: ObjectId;
  config?: MeetingReminderRuntimeConfig;
  instanceId?: string;
  logger?: MeetingInviteLogger;
}

/**
 * Sends every invite row that is waiting. With `meetingId` it only looks at
 * that meeting, which is how a save delivers its invites right away; the
 * scheduled cycle runs without it and also picks up retries.
 */
export async function dispatchMeetingInvites(
  options: DispatchMeetingInvitesOptions = {},
): Promise<MeetingInviteCycleSummary> {
  const summary = emptySummary();
  if (!isMeetingCalendarInvitesEnabled() || !isMailjetConfigured()) {
    return summary;
  }

  const now = options.now ?? new Date();
  const config = options.config ?? readMeetingReminderConfig();
  const logger = options.logger ?? console;

  if (!options.meetingId) {
    const expired = await requeueExpiredInviteLeases({
      now,
      maxAttempts: config.maxAttempts,
    });
    summary.unknown += expired.unknown;
  }

  const due = await findDueInvites({
    now,
    limit: MAX_INVITES_PER_CYCLE,
    ...(options.meetingId ? { meetingId: options.meetingId } : {}),
  });
  const context: DispatchContext = {
    now,
    config,
    instanceId: options.instanceId ?? createMeetingReminderInstanceId(),
    logger,
    summary,
  };
  for (const invite of due) {
    await dispatchInvite(invite, context);
  }

  if (summary.scanned > 0) {
    logger.info("Meeting invite dispatch completed", { ...summary });
  }
  return summary;
}

export async function runMeetingInviteCycle(
  options: Omit<DispatchMeetingInvitesOptions, "meetingId"> = {},
): Promise<MeetingInviteCycleSummary> {
  return dispatchMeetingInvites(options);
}

/**
 * Called after a meeting is saved, cancelled, or deleted. The meeting change
 * is already stored, so a failure here is logged and never fails the request;
 * the scheduled cycle sends whatever is left.
 */
export async function scheduleMeetingCalendarInvites(
  meeting: Meeting,
  options: { deleted?: boolean; logger?: MeetingInviteLogger } = {},
): Promise<void> {
  if (!meeting._id || !meetingUsesCalendarInvites(meeting)) return;
  const logger = options.logger ?? console;
  const meetingId = meeting._id;

  try {
    await syncMeetingCalendarInvites(meeting, {
      ...(options.deleted ? { deleted: true } : {}),
    });
  } catch (error) {
    logger.error("Meeting invite sync failed", {
      meetingId: meetingId.toString(),
      error: error instanceof Error ? error.message : String(error),
    });
    return;
  }

  void dispatchMeetingInvites({ meetingId, logger }).catch((error) => {
    logger.error("Meeting invite dispatch failed", {
      meetingId: meetingId.toString(),
      error: error instanceof Error ? error.message : String(error),
    });
  });
}
