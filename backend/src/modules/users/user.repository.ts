import { Collection, Filter, ObjectId } from "mongodb";
import { getDatabase } from "../../config/database.js";
import { SECURITY_LIMITS } from "../../config/security.js";
import { getDosenCollection } from "../dosen/dosen.repository.js";
import type {
  User,
  UserDirectoryEntry,
  UserReminderContact,
} from "./user.types.js";

const USERS_COLLECTION = "users";

export function getUsersCollection(): Collection<User> {
  return getDatabase().collection<User>(USERS_COLLECTION);
}

export async function findUserByEmail(email: string): Promise<User | null> {
  const collection = getUsersCollection();

  return collection.findOne({
    email: email.toLowerCase(),
  });
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Case-insensitive lookup used when validating a new email address. Legacy
 * accounts may still store a mixed-case address, so an exact match would miss
 * the conflict. `excludeUserId` skips the account being updated.
 */
export async function findUserByEmailAddress(
  email: string,
  excludeUserId?: ObjectId,
): Promise<User | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;

  const filter: Filter<User> = {
    email: { $regex: `^${escapeRegExp(normalized)}$`, $options: "i" },
  };
  if (excludeUserId) {
    filter._id = { $ne: excludeUserId };
  }

  return getUsersCollection().findOne(filter);
}

/**
 * Updates only the login/profile email of an account. Callers must perform the
 * uniqueness checks first; the unique email index remains the final guard.
 */
export async function updateUserEmail(
  userId: ObjectId,
  email: string,
): Promise<boolean> {
  const result = await getUsersCollection().updateOne(
    { _id: userId },
    { $set: { email: email.trim().toLowerCase(), updatedAt: new Date() } },
  );

  return result.matchedCount === 1;
}

/**
 * Renames an internal login account. When the account owns a lecturer profile,
 * the profile name is updated too so the directory and public page never drift.
 */
export async function renameInternalAccount(
  userId: ObjectId,
  fullName: string,
): Promise<{
  user: User | null;
  profileUpdated: boolean;
}> {
  const now = new Date();
  const user = await getUsersCollection().findOneAndUpdate(
    { _id: userId, role: { $in: ["ADMIN", "DOSEN"] } },
    { $set: { displayName: fullName.trim(), updatedAt: now } },
    { returnDocument: "after" },
  );
  if (!user) return { user: null, profileUpdated: false };

  const profile = await getDosenCollection().updateOne(
    { userId },
    { $set: { fullName: fullName.trim(), updatedAt: now } },
  );

  return { user, profileUpdated: profile.matchedCount === 1 };
}

export async function findUserById(id: string): Promise<User | null> {
  if (!ObjectId.isValid(id)) {
    return null;
  }

  const collection = getUsersCollection();

  return collection.findOne({
    _id: new ObjectId(id),
  } as Partial<User>);
}
export async function findUsersByIds(
  ids: ObjectId[],
): Promise<UserDirectoryEntry[]> {
  if (ids.length === 0) return [];

  const users = await getUsersCollection()
    .find(
      { _id: { $in: ids } },
      {
        projection: {
          displayName: 1,
          email: 1,
          role: 1,
          isActive: 1,
          permissions: 1,
        },
      },
    )
    .toArray();

  return withDosenNames(users);
}

export async function findActiveUsersDirectory(): Promise<
  UserDirectoryEntry[]
> {
  const users = await getUsersCollection()
    .find(
      {
        isActive: true,
        role: { $in: ["ADMIN", "DOSEN"] },
      },
      {
        projection: {
          displayName: 1,
          email: 1,
          role: 1,
          isActive: 1,
          permissions: 1,
        },
      },
    )
    .sort({ email: 1 })
    .limit(SECURITY_LIMITS.maxListResults)
    .toArray();

  return withDosenNames(users);
}

export async function findReminderContactsByIds(
  ids: ObjectId[],
): Promise<UserReminderContact[]> {
  if (ids.length === 0) return [];

  const users = await getUsersCollection()
    .find(
      { _id: { $in: ids } },
      {
        projection: {
          displayName: 1,
          email: 1,
          role: 1,
          isActive: 1,
        },
      },
    )
    .toArray();

  return withDosenNames(users);
}

export async function findActiveInternalEmailContacts(): Promise<
  UserReminderContact[]
> {
  const users = await getUsersCollection()
    .find(
      {
        isActive: true,
        role: { $in: ["ADMIN", "DOSEN"] },
      },
      {
        projection: {
          displayName: 1,
          email: 1,
          role: 1,
          isActive: 1,
        },
      },
    )
    .sort({ email: 1 })
    .toArray();

  const seen = new Set<string>();
  const unique = users.filter((user) => {
    const key = user.email.trim().toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return withDosenNames(unique);
}

async function withDosenNames<
  T extends { _id?: ObjectId; displayName?: string },
>(users: T[]): Promise<T[]> {
  const userIds = users
    .map((user) => user._id)
    .filter((value): value is ObjectId => Boolean(value));
  if (userIds.length === 0) return users;

  const profiles = await getDosenCollection()
    .find(
      { userId: { $in: userIds } },
      { projection: { userId: 1, fullName: 1, nip: 1, nidn: 1 } },
    )
    .toArray();
  const profilesByUserId = new Map(
    profiles.map((profile) => [profile.userId.toString(), profile]),
  );

  return users.map((user) => {
    const profile = user._id ? profilesByUserId.get(user._id.toString()) : null;
    return {
      ...user,
      displayName: user.displayName?.trim() || profile?.fullName,
      ...(profile?.nip ? { nip: profile.nip } : {}),
      ...(profile?.nidn ? { nidn: profile.nidn } : {}),
    };
  });
}

export async function countUsers(): Promise<number> {
  const collection = getUsersCollection();

  return collection.countDocuments();
}

export async function incrementUserTokenVersion(id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;

  const result = await getUsersCollection().updateOne(
    { _id: new ObjectId(id) },
    { $inc: { tokenVersion: 1 }, $set: { updatedAt: new Date() } },
  );

  return result.modifiedCount === 1;
}

export async function setUserPassword(
  userId: ObjectId,
  passwordHash: string,
  options: {
    mustChangePassword: boolean;
    incrementTokenVersion: boolean;
    expectedPasswordHash?: string;
  },
): Promise<number | null> {
  const update: Record<string, unknown> = {
    $set: {
      passwordHash,
      mustChangePassword: options.mustChangePassword,
      updatedAt: new Date(),
    },
  };
  if (options.incrementTokenVersion) {
    update.$inc = { tokenVersion: 1 };
  }

  const filter: Filter<User> = { _id: userId };
  if (options.expectedPasswordHash) {
    filter.passwordHash = options.expectedPasswordHash;
  }

  const result = await getUsersCollection().findOneAndUpdate(filter, update, {
    returnDocument: "after",
  });

  return result?.tokenVersion ?? null;
}

export async function deactivateUser(id: ObjectId): Promise<boolean> {
  const result = await getUsersCollection().updateOne(
    { _id: id },
    {
      $set: {
        isActive: false,
        updatedAt: new Date(),
      },
      $inc: { tokenVersion: 1 },
    },
  );

  return result.matchedCount === 1;
}

export async function setUserActive(
  id: ObjectId,
  isActive: boolean,
): Promise<boolean> {
  const result = await getUsersCollection().updateOne(
    { _id: id },
    { $set: { isActive, updatedAt: new Date() }, $inc: { tokenVersion: 1 } },
  );
  return result.matchedCount === 1;
}

export async function deleteUser(id: ObjectId): Promise<boolean> {
  const result = await getUsersCollection().deleteOne({ _id: id });
  return result.deletedCount === 1;
}
