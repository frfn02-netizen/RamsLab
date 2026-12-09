import { randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import { ObjectId } from "mongodb";

import { getDatabase } from "../config/database.js";
import { getDosenCollection } from "../modules/dosen/dosen.repository.js";
import { getUsersCollection } from "../modules/users/user.repository.js";
import type { User } from "../modules/users/user.types.js";

/**
 * The exact display names requested by Pak Dhimas. Aliases are matched against
 * the account email local part, the account display name, and the linked
 * lecturer profile name. Matching is case-insensitive and accepts token,
 * substring, and configured-email matches so an existing production account is
 * updated instead of being duplicated with a generated local address.
 */
export interface InternalParticipantTarget {
  aliases: string[];
  fullName: string;
  /** Explicit production email when one is known. */
  email?: string;
  ensureRole?: "DOSEN";
  ensureActive?: boolean;
}

export const INTERNAL_PARTICIPANT_TARGETS: InternalParticipantTarget[] = [
  {
    aliases: ["danujawijayanto", "danuja", "danuja wijayanto"],
    fullName: "Danuja Wijayanto, MSc.",
  },
  {
    aliases: ["dwi.suasti", "dwi suasti", "suasti"],
    fullName: "Dr. Dwi Suasti A.",
  },
  {
    aliases: ["thariq", "thariq arafatul akbar", "arafatul akbar"],
    fullName: "Thariq Arafatul Akbar, MT.",
  },
  {
    aliases: [
      "sukanegaramanik",
      "sukane gara manik",
      "manik sukanegara",
      "ig manik sukanegara",
    ],
    fullName: "IG Manik Sukanegara, PhD.",
  },
  {
    aliases: ["fadilla", "bu dilla", "dilla", "fadilla indrayuni"],
    fullName: "Fadilla Indrayuni P., PhD.",
    email: "fadilla@its.ac.id",
  },
  {
    aliases: ["ketut", "prof. ketut", "ketut buda artana", "buda artana"],
    fullName: "Prof. Ketut Buda Artana",
    email: "ketutbuda@gmail.com",
  },
  {
    aliases: ["dhimas", "dhimas widhi handani"],
    fullName: "Dr. Eng. Dhimas Widhi Handani",
  },
  {
    aliases: ["emmy", "bu emmy", "emmy pratiwi"],
    fullName: "Dr. Emmy Pratiwi",
  },
  {
    aliases: ["made", "prof made", "i made ariana", "made ariana"],
    fullName: "Prof. I Made Ariana",
  },
  {
    aliases: ["hayy", "bu hayy", "hayy nur", "hayy nur abdillah"],
    fullName: "Dr. Hayy Nur Abdillah",
  },
  {
    aliases: ["dinar", "pak dinar", "dinariyana", "aab dinariyana"],
    fullName: "AAB Dinariyana Dwi P., PhD.",
    email: "dinariyana@yahoo.com",
  },
  {
    aliases: ["putu widhi", "rahwidhi"],
    fullName: "Putu Widhi, ST.",
    email: "rahwidhi@gmail.com",
    ensureRole: "DOSEN",
    ensureActive: true,
  },
];

export interface InternalParticipantIdentity {
  email: string;
  displayName?: string;
  profileName?: string;
}

export interface SyncableUser {
  _id: ObjectId;
  email: string;
  displayName?: string;
  role: User["role"];
  isActive: boolean;
}

export function normalizeParticipantKey(value: string): string {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function participantTokens(value: string): string[] {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function emailLocalPart(email: string): string {
  const trimmed = email.trim().toLowerCase();
  const at = trimmed.indexOf("@");
  return at === -1 ? trimmed : trimmed.slice(0, at);
}

/**
 * True when an account is a plausible match for one of Pak Dhimas' targets.
 * Matching is case-insensitive and checks, in order:
 *
 * 1. the configured production email (exact, then local part);
 * 2. exact normalized email / email-local-part / display-name / profile-name;
 * 3. whole-token equality on any of those values ("ketut.buda" -> "ketut");
 * 4. distinctive substrings (5+ characters) of email or names;
 * 5. the approved full name as a final safety net.
 *
 * The substring rules matter for real addresses such as
 * `ketutbuda@gmail.com`, `dinariyana@yahoo.com`, and ITS addresses where the
 * local part is the lecturer's name with punctuation removed.
 */
export function participantMatchesTarget(
  identity: InternalParticipantIdentity,
  target: InternalParticipantTarget,
): boolean {
  const email = identity.email?.trim() ?? "";
  const emailValues = [email, emailLocalPart(email)].filter(Boolean);
  const nameValues = [identity.displayName, identity.profileName]
    .filter((value): value is string => Boolean(value?.trim()))
    .map((value) => value.trim());

  const emailKeys = emailValues
    .map(normalizeParticipantKey)
    .filter(Boolean);
  const nameKeys = nameValues.map(normalizeParticipantKey).filter(Boolean);
  const emailTokens = new Set(emailValues.flatMap(participantTokens));
  const nameTokens = new Set(nameValues.flatMap(participantTokens));

  const configuredEmail = target.email?.trim().toLowerCase() ?? "";
  if (configuredEmail) {
    if (email.toLowerCase() === configuredEmail) return true;
    const configuredKey = normalizeParticipantKey(emailLocalPart(configuredEmail));
    if (
      configuredKey &&
      (emailKeys.includes(configuredKey) || emailTokens.has(configuredKey))
    ) {
      return true;
    }
    if (
      configuredKey.length >= 5 &&
      emailKeys.some((key) => key.includes(configuredKey))
    ) {
      return true;
    }
  }

  const fullNameKey = normalizeParticipantKey(target.fullName);
  if (
    fullNameKey.length >= 8 &&
    nameKeys.some(
      (key) =>
        key.length >= 8 &&
        (key.includes(fullNameKey) || fullNameKey.includes(key)),
    )
  ) {
    return true;
  }

  return target.aliases.some((rawAlias) => {
    const alias = normalizeParticipantKey(rawAlias);
    if (!alias) return false;
    if (emailKeys.includes(alias) || nameKeys.includes(alias)) return true;
    if (emailTokens.has(alias) || nameTokens.has(alias)) return true;
    if (alias.length < 5) return false;
    return (
      emailKeys.some((key) => key.includes(alias)) ||
      nameKeys.some((key) => key.includes(alias))
    );
  });
}

export function slugForTarget(target: InternalParticipantTarget): string {
  return normalizeParticipantKey(target.aliases[0] ?? target.fullName);
}

export function fallbackEmailForTarget(
  target: InternalParticipantTarget,
): string {
  if (target.email) return target.email.trim().toLowerCase();
  return `${slugForTarget(target)}@rams.local`;
}

export interface SyncSummaryRow {
  fullName: string;
  email: string;
  action: "updated" | "created" | "unchanged";
  profileUpdated: boolean;
  /** Field-level diff that would be (or was) written. */
  changes: string[];
}

export interface SyncResult {
  rows: SyncSummaryRow[];
  updated: number;
  created: number;
  unchanged: number;
  dryRun: boolean;
}

export interface SyncOptions {
  dryRun?: boolean;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function linkedProfileNames(): Promise<Map<string, string>> {
  const profiles = await getDosenCollection()
    .find({}, { projection: { userId: 1, fullName: 1 } })
    .toArray();
  return new Map(
    profiles.map((profile) => [
      profile.userId.toString(),
      profile.fullName ?? "",
    ]),
  );
}

/**
 * Idempotently aligns internal account display names and linked lecturer
 * profile names with Pak Dhimas' approved formatting.
 *
 * With `dryRun: true` every read still happens and the exact planned actions
 * are computed in memory, but no `insertOne` or `updateOne` is issued.
 */
export async function runInternalParticipantSync(
  options: SyncOptions = {},
): Promise<SyncResult> {
  const dryRun = options.dryRun === true;
  const usersCollection = getUsersCollection();
  const dosenCollection = getDosenCollection();
  const users = (await usersCollection
    .find(
      { role: { $in: ["ADMIN", "DOSEN"] } },
      {
        projection: {
          displayName: 1,
          email: 1,
          role: 1,
          isActive: 1,
        },
      },
    )
    .toArray()) as unknown as SyncableUser[];
  const profileNames = await linkedProfileNames();
  const claimedUserIds = new Set<string>();
  const rows: SyncSummaryRow[] = [];

  const findLocalByEmail = (email: string) =>
    users.find(
      (user) =>
        !claimedUserIds.has(user._id.toString()) &&
        user.email.trim().toLowerCase() === email.trim().toLowerCase(),
    );

  for (const target of INTERNAL_PARTICIPANT_TARGETS) {
    const match = users.find(
      (user) =>
        !claimedUserIds.has(user._id.toString()) &&
        participantMatchesTarget(
          {
            email: user.email,
            displayName: user.displayName,
            profileName: profileNames.get(user._id.toString()),
          },
          target,
        ),
    );

    const now = new Date();
    if (!match) {
      const email = fallbackEmailForTarget(target);
      const existing =
        findLocalByEmail(email) ??
        ((await usersCollection.findOne({
          email: { $regex: `^${escapeRegExp(email)}$`, $options: "i" },
        })) as unknown as SyncableUser | null);

      if (existing) {
        // A race, a case-variant email, or an account outside the initial
        // scan: update it in place instead of creating a duplicate.
        const existingId = existing._id.toString();
        if (claimedUserIds.has(existingId)) {
          throw new Error(
            `Participant sync conflict: ${email} is already matched by another target`,
          );
        }
        claimedUserIds.add(existingId);
        const needsName = existing.displayName?.trim() !== target.fullName;
        const needsRole =
          Boolean(target.ensureRole) && existing.role !== target.ensureRole;
        const needsActive =
          Boolean(target.ensureActive) && !existing.isActive;
        const profile = profileNames.get(existingId);
        const profileUpdated =
          profile !== undefined && profile !== target.fullName;

        const changes: string[] = [];
        if (needsName) {
          changes.push(
            `displayName: ${existing.displayName?.trim() || "(empty)"} -> ${target.fullName}`,
          );
        }
        if (needsRole) {
          changes.push(`role: ${existing.role} -> ${target.ensureRole}`);
        }
        if (needsActive) changes.push("isActive: false -> true");
        if (profileUpdated) {
          changes.push(`dosen.fullName: ${profile} -> ${target.fullName}`);
        }

        if (!dryRun && (needsName || needsRole || needsActive)) {
          await usersCollection.updateOne(
            { _id: existing._id },
            {
              $set: {
                ...(needsName ? { displayName: target.fullName } : {}),
                ...(needsRole ? { role: target.ensureRole } : {}),
                ...(needsActive ? { isActive: true } : {}),
                updatedAt: now,
              },
            },
          );
        }
        if (needsName) existing.displayName = target.fullName;
        if (needsRole && target.ensureRole) existing.role = target.ensureRole;
        if (needsActive) existing.isActive = true;

        if (!dryRun && profileUpdated) {
          await dosenCollection.updateOne(
            { userId: existing._id },
            { $set: { fullName: target.fullName, updatedAt: now } },
          );
        }
        if (profileUpdated) profileNames.set(existingId, target.fullName);

        rows.push({
          fullName: target.fullName,
          email: existing.email,
          action: changes.length ? "updated" : "unchanged",
          profileUpdated,
          changes,
        });
        continue;
      }

      let createdId: ObjectId;
      if (dryRun) {
        createdId = new ObjectId();
      } else {
        const passwordHash = await bcrypt.hash(
          randomBytes(24).toString("hex"),
          12,
        );
        const inserted = await usersCollection.insertOne({
          displayName: target.fullName,
          email,
          passwordHash,
          role: target.ensureRole ?? "DOSEN",
          isActive: true,
          mustChangePassword: true,
          tokenVersion: 0,
          lastLoginAt: null,
          createdAt: now,
          updatedAt: now,
        });
        createdId = inserted.insertedId;
      }
      claimedUserIds.add(createdId.toString());
      // Keep the in-memory view consistent so a later target cannot plan a
      // second account for the same (would-be) user.
      users.push({
        _id: createdId,
        email,
        displayName: target.fullName,
        role: target.ensureRole ?? "DOSEN",
        isActive: true,
      });
      rows.push({
        fullName: target.fullName,
        email,
        action: "created",
        profileUpdated: false,
        changes: [`create account (${email})`],
      });
      continue;
    }

    claimedUserIds.add(match._id.toString());
    const needsName = match.displayName?.trim() !== target.fullName;
    const needsRole =
      Boolean(target.ensureRole) && match.role !== target.ensureRole;
    const needsActive = Boolean(target.ensureActive) && !match.isActive;
    const profile = profileNames.get(match._id.toString());
    const profileUpdated = profile !== undefined && profile !== target.fullName;

    const changes: string[] = [];
    if (needsName) {
      changes.push(
        `displayName: ${match.displayName?.trim() || "(empty)"} -> ${target.fullName}`,
      );
    }
    if (needsRole) {
      changes.push(`role: ${match.role} -> ${target.ensureRole}`);
    }
    if (needsActive) changes.push("isActive: false -> true");
    if (profileUpdated) {
      changes.push(`dosen.fullName: ${profile} -> ${target.fullName}`);
    }

    if (!dryRun && (needsName || needsRole || needsActive)) {
      await usersCollection.updateOne(
        { _id: match._id },
        {
          $set: {
            ...(needsName ? { displayName: target.fullName } : {}),
            ...(needsRole ? { role: target.ensureRole } : {}),
            ...(needsActive ? { isActive: true } : {}),
            updatedAt: now,
          },
        },
      );
    }
    if (needsName) match.displayName = target.fullName;
    if (needsRole && target.ensureRole) match.role = target.ensureRole;
    if (needsActive) match.isActive = true;

    if (!dryRun && profileUpdated) {
      await dosenCollection.updateOne(
        { userId: match._id },
        { $set: { fullName: target.fullName, updatedAt: now } },
      );
    }
    if (profileUpdated) profileNames.set(match._id.toString(), target.fullName);

    rows.push({
      fullName: target.fullName,
      email: match.email,
      action: changes.length ? "updated" : "unchanged",
      profileUpdated,
      changes,
    });
  }

  return {
    rows,
    updated: rows.filter((row) => row.action === "updated").length,
    created: rows.filter((row) => row.action === "created").length,
    unchanged: rows.filter((row) => row.action === "unchanged").length,
    dryRun,
  };
}

export function formatSyncSummary(rows: SyncSummaryRow[]): string {
  const header = [
    "Name".padEnd(38),
    "Email".padEnd(32),
    "Action".padEnd(11),
    "Profile",
  ].join(" ");
  const lines = rows.flatMap((row) => {
    const line = [
      row.fullName.padEnd(38),
      row.email.padEnd(32),
      row.action.padEnd(11),
      row.profileUpdated ? "updated" : "-",
    ].join(" ");
    if (row.changes.length === 0) return [line];
    return [line, `  -> ${row.changes.join("; ")}`];
  });
  return [header, "-".repeat(header.length), ...lines].join("\n");
}

/** Closes the shared MongoDB client so the CLI exits cleanly. */
export async function closeSyncDatabase(): Promise<void> {
  await getDatabase().client.close();
}
