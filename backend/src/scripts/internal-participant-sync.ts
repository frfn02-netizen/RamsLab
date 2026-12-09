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
 * lecturer profile name. Multi-word aliases also match as name fragments.
 */
export interface InternalParticipantTarget {
  aliases: string[];
  fullName: string;
  /** Explicit production email when no email prefix can be inferred. */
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
  },
  {
    aliases: ["ketut", "prof. ketut", "ketut buda artana", "buda artana"],
    fullName: "Prof. Ketut Buda Artana",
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

/**
 * True when an account is a plausible match for one of Pak Dhimas' targets.
 * Exact email/name keys win, and distinctive fragments (5+ characters) can
 * match inside a full display or lecturer profile name.
 */
export function participantMatchesTarget(
  identity: InternalParticipantIdentity,
  target: InternalParticipantTarget,
): boolean {
  const emailKeys = [
    identity.email,
    identity.email.split("@", 1)[0] ?? "",
  ].map(normalizeParticipantKey);
  const nameKeys = [identity.displayName, identity.profileName]
    .filter((value): value is string => Boolean(value))
    .map(normalizeParticipantKey)
    .filter(Boolean);

  return target.aliases.some((rawAlias) => {
    const alias = normalizeParticipantKey(rawAlias);
    if (!alias) return false;
    if (emailKeys.includes(alias)) return true;
    if (nameKeys.includes(alias)) return true;
    return alias.length >= 5 && nameKeys.some((name) => name.includes(alias));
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
}

export interface SyncResult {
  rows: SyncSummaryRow[];
  updated: number;
  created: number;
  unchanged: number;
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
 */
export async function runInternalParticipantSync(): Promise<SyncResult> {
  const usersCollection = getUsersCollection();
  const dosenCollection = getDosenCollection();
  const users = await usersCollection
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
    .toArray();
  const profileNames = await linkedProfileNames();
  const claimedUserIds = new Set<string>();
  const rows: SyncSummaryRow[] = [];

  for (const target of INTERNAL_PARTICIPANT_TARGETS) {
    const match = users
      .filter((user) => !claimedUserIds.has(user._id.toString()))
      .find((user) =>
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
      const existing = await usersCollection.findOne({ email });
      if (existing) {
        // A race or an account outside the initial scan: update it in place.
        claimedUserIds.add(existing._id.toString());
        await usersCollection.updateOne(
          { _id: existing._id },
          {
            $set: {
              displayName: target.fullName,
              updatedAt: now,
              ...(target.ensureRole ? { role: target.ensureRole } : {}),
              ...(target.ensureActive ? { isActive: true } : {}),
            },
          },
        );
        rows.push({
          fullName: target.fullName,
          email,
          action: "updated",
          profileUpdated: false,
        });
        continue;
      }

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
      claimedUserIds.add(inserted.insertedId.toString());
      rows.push({
        fullName: target.fullName,
        email,
        action: "created",
        profileUpdated: false,
      });
      continue;
    }

    claimedUserIds.add(match._id.toString());
    const needsName = match.displayName?.trim() !== target.fullName;
    const needsRole = Boolean(target.ensureRole) && match.role !== target.ensureRole;
    const needsActive = Boolean(target.ensureActive) && !match.isActive;

    if (needsName || needsRole || needsActive) {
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

    const profile = profileNames.get(match._id.toString());
    const profileUpdated = profile !== undefined && profile !== target.fullName;
    if (profileUpdated) {
      await dosenCollection.updateOne(
        { userId: match._id },
        { $set: { fullName: target.fullName, updatedAt: now } },
      );
    }

    rows.push({
      fullName: target.fullName,
      email: match.email,
      action:
        needsName || needsRole || needsActive || profileUpdated
          ? "updated"
          : "unchanged",
      profileUpdated,
    });
  }

  return {
    rows,
    updated: rows.filter((row) => row.action === "updated").length,
    created: rows.filter((row) => row.action === "created").length,
    unchanged: rows.filter((row) => row.action === "unchanged").length,
  };
}

export function formatSyncSummary(rows: SyncSummaryRow[]): string {
  const header = [
    "Name".padEnd(38),
    "Email".padEnd(32),
    "Action".padEnd(11),
    "Profile",
  ].join(" ");
  const lines = rows.map((row) =>
    [
      row.fullName.padEnd(38),
      row.email.padEnd(32),
      row.action.padEnd(11),
      row.profileUpdated ? "updated" : "-",
    ].join(" "),
  );
  return [header, "-".repeat(header.length), ...lines].join("\n");
}

/** Closes the shared MongoDB client so the CLI exits cleanly. */
export async function closeSyncDatabase(): Promise<void> {
  await getDatabase().client.close();
}
