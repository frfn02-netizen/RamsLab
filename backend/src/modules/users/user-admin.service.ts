import { ObjectId, type Filter } from "mongodb";

import { HttpError } from "../../middlewares/error.middleware.js";
import { recordAuthAudit } from "../auth/auth.audit.js";
import { deletePasswordResetTokensForUser } from "../auth/password-reset.repository.js";
import { getAlumniCollection } from "../alumni/alumni.repository.js";
import { getDosenCollection } from "../dosen/dosen.repository.js";
import {
  removeUserFromMeetings,
  summarizeUserMeetingReferences,
} from "../meetings/meeting.repository.js";
import { escapeRegExp, getUsersCollection } from "./user.repository.js";
import type {
  AdminUserListQuery,
  AdminUserUpdateInput,
} from "./user.schema.js";
import {
  checkAccountDeletion,
  checkAccountUpdate,
  type AccountGuardViolation,
} from "./user-admin.policy.js";
import type { User, UserRole } from "./user.types.js";
import { isAlumniResearchAssociate } from "./user.access.js";

export type LinkedProfile = "DOSEN" | "ALUMNI" | null;

export interface AdminUserView {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  /** Alumni account with the Research Associate add-on (meetings access). */
  researchAssociate: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string | null;
  linkedProfile: LinkedProfile;
  isSelf: boolean;
}

export interface AccountDeletionImpact {
  user: AdminUserView;
  canDelete: boolean;
  blockers: AccountGuardViolation[];
  meetings: {
    total: number;
    upcoming: number;
    created: number;
    blocking: { id: string; title: string; startAt: string }[];
  };
}

const NAME_LOOKUP_LIMIT = 500;

function parseUserId(id: string): ObjectId {
  if (!ObjectId.isValid(id)) throw new HttpError(400, "Invalid user id");
  return new ObjectId(id);
}

function guardError(violation: AccountGuardViolation, status = 409) {
  return new HttpError(status, violation.message, undefined, violation.code);
}

async function profilesFor(userIds: ObjectId[]) {
  if (userIds.length === 0) {
    return { dosen: new Map<string, string>(), alumni: new Map<string, string>() };
  }
  const [dosen, alumni] = await Promise.all([
    getDosenCollection()
      .find({ userId: { $in: userIds } }, { projection: { userId: 1, fullName: 1 } })
      .toArray(),
    getAlumniCollection()
      .find({ userId: { $in: userIds } }, { projection: { userId: 1, fullName: 1 } })
      .toArray(),
  ]);
  return {
    dosen: new Map(dosen.map((p) => [p.userId.toString(), p.fullName ?? ""])),
    alumni: new Map(alumni.map((p) => [p.userId.toString(), p.fullName ?? ""])),
  };
}

function toView(
  user: User,
  actorId: string,
  profiles: Awaited<ReturnType<typeof profilesFor>>,
): AdminUserView {
  const id = user._id!.toString();
  const dosenName = profiles.dosen.get(id);
  const alumniName = profiles.alumni.get(id);
  const linkedProfile: LinkedProfile =
    dosenName !== undefined ? "DOSEN" : alumniName !== undefined ? "ALUMNI" : null;
  return {
    id,
    email: user.email,
    displayName:
      user.displayName?.trim() ||
      dosenName?.trim() ||
      alumniName?.trim() ||
      user.email.split("@", 1)[0] ||
      user.email,
    role: user.role,
    isActive: user.isActive === true,
    researchAssociate: isAlumniResearchAssociate(user),
    mustChangePassword: user.mustChangePassword === true,
    lastLoginAt: user.lastLoginAt ? new Date(user.lastLoginAt).toISOString() : null,
    createdAt: user.createdAt ? new Date(user.createdAt).toISOString() : null,
    linkedProfile,
    isSelf: id === actorId,
  };
}

async function loadTarget(id: ObjectId): Promise<User> {
  const user = await getUsersCollection().findOne(
    { _id: id },
    { projection: { passwordHash: 0 } },
  );
  if (!user) throw new HttpError(404, "User not found");
  return user as User;
}

function countOtherActiveAdmins(targetId: ObjectId) {
  return getUsersCollection().countDocuments({
    _id: { $ne: targetId },
    role: "ADMIN",
    isActive: true,
  });
}

const LAST_ADMIN_ERROR = () =>
  new HttpError(
    409,
    "At least one active admin account must remain",
    undefined,
    "LAST_ADMIN",
  );

/**
 * The guards run before the write, so two admins acting on each other at the
 * same moment could both pass. Recount after the write and let the caller undo
 * it when no active admin is left.
 */
async function noActiveAdminLeft(): Promise<boolean> {
  return (
    (await getUsersCollection().countDocuments({
      role: "ADMIN",
      isActive: true,
    })) === 0
  );
}

export async function listUsersForAdmin(
  query: AdminUserListQuery,
  actorId: string,
) {
  const users = getUsersCollection();
  const conditions: Filter<User>[] = [];
  if (query.role === "RESEARCH_ASSOCIATE") {
    // Research Associates are the role itself plus alumni with the add-on.
    conditions.push({
      $or: [
        { role: "RESEARCH_ASSOCIATE" },
        { role: "ALUMNI", researchAssociate: true },
      ],
    });
  } else if (query.role) {
    conditions.push({ role: query.role });
  }
  if (query.status) conditions.push({ isActive: query.status === "active" });

  const search = query.search.trim();
  if (search) {
    const pattern = { $regex: escapeRegExp(search), $options: "i" };
    const [dosen, alumni] = await Promise.all([
      getDosenCollection()
        .find({ fullName: pattern }, { projection: { userId: 1 } })
        .limit(NAME_LOOKUP_LIMIT)
        .toArray(),
      getAlumniCollection()
        .find({ fullName: pattern }, { projection: { userId: 1 } })
        .limit(NAME_LOOKUP_LIMIT)
        .toArray(),
    ]);
    const profileUserIds = [...dosen, ...alumni]
      .map((profile) => profile.userId)
      .filter((value): value is ObjectId => value instanceof ObjectId);
    conditions.push({
      $or: [
        { email: pattern },
        { displayName: pattern },
        ...(profileUserIds.length ? [{ _id: { $in: profileUserIds } }] : []),
      ],
    });
  }
  const filter: Filter<User> = conditions.length ? { $and: conditions } : {};

  const [total, page] = await Promise.all([
    users.countDocuments(filter),
    users
      .find(filter, { projection: { passwordHash: 0 } })
      .sort({ email: 1, _id: 1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .toArray(),
  ]);
  const profiles = await profilesFor(page.map((user) => user._id!));

  return {
    items: page.map((user) => toView(user as User, actorId, profiles)),
    total,
    page: query.page,
    limit: query.limit,
    totalPages: Math.max(1, Math.ceil(total / query.limit)),
  };
}

export async function getAccountDeletionImpact(
  targetId: string,
  actorId: string,
): Promise<AccountDeletionImpact> {
  const id = parseUserId(targetId);
  const user = await loadTarget(id);
  const [profiles, otherActiveAdmins, meetings] = await Promise.all([
    profilesFor([id]),
    countOtherActiveAdmins(id),
    summarizeUserMeetingReferences(id),
  ]);
  const view = toView(user, actorId, profiles);
  const blockers = checkAccountDeletion({
    actorId,
    target: { id: view.id, role: user.role, isActive: view.isActive },
    otherActiveAdmins,
    linkedProfile: view.linkedProfile,
    soleMeetingPicCount: meetings.blocking.length,
  });

  return {
    user: view,
    canDelete: blockers.length === 0,
    blockers,
    meetings: {
      total: meetings.total,
      upcoming: meetings.upcoming,
      created: meetings.created,
      blocking: meetings.blocking.slice(0, 10).map((meeting) => ({
        id: meeting._id!.toString(),
        title: meeting.title,
        startAt: meeting.startAt.toISOString(),
      })),
    },
  };
}

/**
 * Changes role and/or active status. Any real change bumps tokenVersion, so the
 * account's current sessions stop working on their next request.
 */
export async function updateUserAccess(
  targetId: string,
  actorId: string,
  input: AdminUserUpdateInput,
  ip?: string,
): Promise<AdminUserView> {
  const id = parseUserId(targetId);
  const user = await loadTarget(id);
  const target = {
    id: id.toString(),
    role: user.role,
    isActive: user.isActive === true,
  };
  const violation = checkAccountUpdate(
    actorId,
    target,
    input,
    await countOtherActiveAdmins(id),
  );
  if (violation) {
    throw guardError(violation, violation.code === "LAST_ADMIN" ? 409 : 400);
  }

  const set: Partial<User> = {};
  if (input.role !== undefined && input.role !== user.role) set.role = input.role;
  if (input.isActive !== undefined && input.isActive !== target.isActive) {
    set.isActive = input.isActive;
  }
  const currentlyResearchAssociate = user.researchAssociate === true;
  if (
    input.researchAssociate !== undefined &&
    input.researchAssociate !== currentlyResearchAssociate
  ) {
    set.researchAssociate = input.researchAssociate;
  }

  const profiles = await profilesFor([id]);
  if (Object.keys(set).length === 0) return toView(user, actorId, profiles);

  // Match the state the guards were evaluated against, so two admins editing
  // the same account at once cannot both pass a last-admin check.
  const updated = await getUsersCollection().findOneAndUpdate(
    {
      _id: id,
      role: user.role,
      isActive: user.isActive,
      researchAssociate: currentlyResearchAssociate ? true : { $ne: true },
    },
    { $set: { ...set, updatedAt: new Date() }, $inc: { tokenVersion: 1 } },
    { returnDocument: "after", projection: { passwordHash: 0 } },
  );
  if (!updated) {
    throw new HttpError(409, "The account changed meanwhile. Reload and try again");
  }
  if (user.role === "ADMIN" && (await noActiveAdminLeft())) {
    await getUsersCollection().updateOne(
      { _id: id },
      { $set: { role: user.role, isActive: user.isActive, updatedAt: new Date() } },
    );
    throw LAST_ADMIN_ERROR();
  }

  const actorObjectId = ObjectId.isValid(actorId) ? new ObjectId(actorId) : null;
  if (set.role) {
    await recordAuthAudit({
      action: "ADMIN_USER_ROLE_CHANGED",
      actorUserId: actorObjectId,
      targetUserId: id,
      targetEmail: user.email,
      details: { from: user.role, to: set.role },
      ip,
    });
  }
  if (set.researchAssociate !== undefined) {
    await recordAuthAudit({
      action: "ADMIN_USER_RESEARCH_ASSOCIATE_CHANGED",
      actorUserId: actorObjectId,
      targetUserId: id,
      targetEmail: user.email,
      details: { researchAssociate: set.researchAssociate },
      ip,
    });
  }
  if (set.isActive !== undefined) {
    await recordAuthAudit({
      action: set.isActive ? "ADMIN_USER_ACTIVATED" : "ADMIN_USER_DEACTIVATED",
      actorUserId: actorObjectId,
      targetUserId: id,
      targetEmail: user.email,
      ip,
    });
  }

  return toView(updated as User, actorId, profiles);
}

/**
 * Hard delete with reference cleanup. The account is deactivated first so its
 * sessions are revoked even if a later step fails; a partial failure therefore
 * leaves a disabled account, never a live one.
 */
export async function deleteUserAccount(
  targetId: string,
  actorId: string,
  ip?: string,
) {
  const impact = await getAccountDeletionImpact(targetId, actorId);
  if (!impact.canDelete) {
    const [first] = impact.blockers;
    throw new HttpError(409, first.message, { blockers: impact.blockers }, first.code);
  }

  const id = new ObjectId(impact.user.id);
  const users = getUsersCollection();
  const deactivated = await users.updateOne(
    { _id: id, role: impact.user.role },
    { $set: { isActive: false, updatedAt: new Date() }, $inc: { tokenVersion: 1 } },
  );
  if (deactivated.matchedCount !== 1) {
    throw new HttpError(409, "The account changed meanwhile. Reload and try again");
  }
  if (impact.user.role === "ADMIN" && (await noActiveAdminLeft())) {
    await users.updateOne(
      { _id: id },
      { $set: { isActive: impact.user.isActive, updatedAt: new Date() } },
    );
    throw LAST_ADMIN_ERROR();
  }

  const meetingsUpdated = await removeUserFromMeetings(id);
  await deletePasswordResetTokensForUser(id);
  const deleted = await users.deleteOne({ _id: id });
  if (deleted.deletedCount !== 1) {
    throw new HttpError(500, "Failed to delete account");
  }

  await recordAuthAudit({
    action: "ADMIN_USER_DELETED",
    actorUserId: ObjectId.isValid(actorId) ? new ObjectId(actorId) : null,
    targetUserId: id,
    targetEmail: impact.user.email,
    details: { role: impact.user.role, meetingsUpdated },
    ip,
  });

  return {
    id: impact.user.id,
    email: impact.user.email,
    meetingsUpdated,
  };
}
