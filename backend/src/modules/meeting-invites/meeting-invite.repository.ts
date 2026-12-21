import { MongoServerError, type ObjectId } from "mongodb";

import { getMeetingInvitesCollection } from "./meeting-invite.index.js";
import type { InvitePlanAction } from "./meeting-invite.planner.js";
import type {
  MeetingCalendarInvite,
  MeetingInviteFailureReason,
  MeetingInviteState,
} from "./meeting-invite.types.js";

export async function findInvitesForMeeting(
  meetingId: ObjectId,
): Promise<MeetingCalendarInvite[]> {
  return getMeetingInvitesCollection().find({ meetingId }).toArray();
}

export async function findInviteForRecipient(
  meetingId: ObjectId,
  recipientEmail: string,
): Promise<MeetingCalendarInvite | null> {
  return getMeetingInvitesCollection().findOne({ meetingId, recipientEmail });
}

/**
 * Applies one planned change. Returns false when the row changed since it was
 * read (a version mismatch or a concurrent insert), so the caller can re-plan.
 */
export async function applyInvitePlan(action: InvitePlanAction): Promise<boolean> {
  const collection = getMeetingInvitesCollection();

  if (action.kind === "insert") {
    try {
      await collection.insertOne({ ...action.row });
      return true;
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) {
        return false;
      }
      throw error;
    }
  }

  const result = await collection.updateOne(
    { _id: action.id, version: action.expectedVersion },
    { $set: action.set, $inc: { version: 1 } },
  );
  return result.modifiedCount === 1;
}

export async function findDueInvites(options: {
  now: Date;
  limit: number;
  meetingId?: ObjectId;
}): Promise<MeetingCalendarInvite[]> {
  return getMeetingInvitesCollection()
    .find({
      ...(options.meetingId ? { meetingId: options.meetingId } : {}),
      status: "pending",
      $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: options.now } }],
    })
    .sort({ updatedAt: 1 })
    .limit(options.limit)
    .toArray();
}

export async function claimInvite(options: {
  id: ObjectId;
  leaseOwner: string;
  now: Date;
  leaseMs: number;
  maxAttempts: number;
}): Promise<MeetingCalendarInvite | null> {
  return getMeetingInvitesCollection().findOneAndUpdate(
    {
      _id: options.id,
      status: "pending",
      attempts: { $lt: options.maxAttempts },
      $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: options.now } }],
    },
    {
      $set: {
        status: "sending",
        leaseOwner: options.leaseOwner,
        leaseExpiresAt: new Date(options.now.getTime() + options.leaseMs),
        lastAttemptAt: options.now,
        updatedAt: options.now,
      },
      $inc: { attempts: 1, version: 1 },
    },
    { returnDocument: "after" },
  );
}

export interface InviteDeliveredState {
  state: MeetingInviteState;
  sequence: number;
  fingerprint: string;
  provider: string;
  providerMessageId?: string;
}

/**
 * Ends a claim. When the desired state did not change during the send, the row
 * becomes `finalStatus`. When it did change, the row goes back to `pending` so
 * the newer state is sent next, while keeping what was actually delivered.
 */
export async function completeInviteClaim(options: {
  claimed: MeetingCalendarInvite;
  leaseOwner: string;
  now: Date;
  finalStatus: "synced" | "skipped";
  delivered?: InviteDeliveredState;
}): Promise<"final" | "requeued" | "lost"> {
  const { claimed, leaseOwner, now, delivered } = options;
  if (!claimed._id) return "lost";

  const deliveredFields = delivered
    ? {
        sentState: delivered.state,
        sentSequence: delivered.sequence,
        sentFingerprint: delivered.fingerprint,
        sentAt: now,
        provider: delivered.provider,
        providerMessageId: delivered.providerMessageId ?? null,
      }
    : {};
  const released = {
    leaseOwner: null,
    leaseExpiresAt: null,
    lastFailureReason: null,
    updatedAt: now,
  };
  const collection = getMeetingInvitesCollection();

  const unchanged = await collection.updateOne(
    {
      _id: claimed._id,
      status: "sending",
      leaseOwner,
      revision: claimed.revision,
    },
    {
      $set: {
        ...deliveredFields,
        ...released,
        status: options.finalStatus,
        nextAttemptAt: null,
      },
      $inc: { version: 1 },
    },
  );
  if (unchanged.modifiedCount === 1) return "final";

  const changed = await collection.updateOne(
    { _id: claimed._id, status: "sending", leaseOwner },
    {
      $set: {
        ...deliveredFields,
        ...released,
        status: "pending",
        attempts: 0,
        nextAttemptAt: null,
      },
      $inc: { version: 1 },
    },
  );
  return changed.modifiedCount === 1 ? "requeued" : "lost";
}

export async function retryInviteClaim(options: {
  claimed: MeetingCalendarInvite;
  leaseOwner: string;
  now: Date;
  nextAttemptAt: Date;
  reason: MeetingInviteFailureReason;
}): Promise<boolean> {
  if (!options.claimed._id) return false;
  const result = await getMeetingInvitesCollection().updateOne(
    { _id: options.claimed._id, status: "sending", leaseOwner: options.leaseOwner },
    {
      $set: {
        status: "pending",
        nextAttemptAt: options.nextAttemptAt,
        lastFailureReason: options.reason,
        leaseOwner: null,
        leaseExpiresAt: null,
        updatedAt: options.now,
      },
      $inc: { version: 1 },
    },
  );
  return result.modifiedCount === 1;
}

/**
 * Marks a claim as failed or unknown. If the desired state changed while the
 * send was in flight, the row is requeued instead so the newer state goes out.
 */
export async function failInviteClaim(options: {
  claimed: MeetingCalendarInvite;
  leaseOwner: string;
  now: Date;
  status: "failed" | "unknown";
  reason: MeetingInviteFailureReason;
}): Promise<"final" | "requeued" | "lost"> {
  const { claimed, leaseOwner, now } = options;
  if (!claimed._id) return "lost";
  const collection = getMeetingInvitesCollection();
  const released = {
    lastFailureReason: options.reason,
    leaseOwner: null,
    leaseExpiresAt: null,
    nextAttemptAt: null,
    updatedAt: now,
  };

  const unchanged = await collection.updateOne(
    { _id: claimed._id, status: "sending", leaseOwner, revision: claimed.revision },
    { $set: { ...released, status: options.status }, $inc: { version: 1 } },
  );
  if (unchanged.modifiedCount === 1) return "final";

  const changed = await collection.updateOne(
    { _id: claimed._id, status: "sending", leaseOwner },
    { $set: { ...released, status: "pending", attempts: 0 }, $inc: { version: 1 } },
  );
  return changed.modifiedCount === 1 ? "requeued" : "lost";
}

/**
 * A lease that expired means the process stopped mid-send. Resending is safe
 * because the same UID and SEQUENCE update the existing event instead of
 * adding a second one, so these rows go back to the queue until their
 * attempts run out.
 */
export async function requeueExpiredInviteLeases(options: {
  now: Date;
  maxAttempts: number;
}): Promise<{ requeued: number; unknown: number }> {
  const { now, maxAttempts } = options;
  const collection = getMeetingInvitesCollection();
  const released = {
    nextAttemptAt: null,
    leaseOwner: null,
    leaseExpiresAt: null,
    updatedAt: now,
  };

  const requeued = await collection.updateMany(
    {
      status: "sending",
      leaseExpiresAt: { $lte: now },
      attempts: { $lt: maxAttempts },
    },
    { $set: { ...released, status: "pending" }, $inc: { version: 1 } },
  );
  const exhausted = await collection.updateMany(
    { status: "sending", leaseExpiresAt: { $lte: now } },
    {
      $set: { ...released, status: "unknown", lastFailureReason: "timeout" },
      $inc: { version: 1 },
    },
  );
  return { requeued: requeued.modifiedCount, unknown: exhausted.modifiedCount };
}
