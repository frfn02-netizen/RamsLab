import "dotenv/config";
import { basename } from "node:path";
import bcrypt from "bcrypt";
import { randomUUID } from "node:crypto";

import { connectDatabase } from "../config/database.js";
import { env } from "../config/env.js";
import { getUsersCollection } from "../modules/users/user.repository.js";
import { USER_ROLES } from "../modules/users/user.types.js";

const DUMMY_COUNT = 10;
const DUMMY_EMAIL_DOMAIN = "rams-test.local";

export const DUMMY_PARTICIPANT_EMAILS = Array.from(
  { length: DUMMY_COUNT },
  (_, index) =>
    `dummy.participant${String(index + 1).padStart(2, "0")}@${DUMMY_EMAIL_DOMAIN}`,
);

function assertAllowedEnvironment() {
  if (env.NODE_ENV === "production") {
    throw new Error("Refusing to seed dummy participants in production");
  }
}

async function cleanDummyParticipants() {
  const result = await getUsersCollection().deleteMany({
    email: { $in: DUMMY_PARTICIPANT_EMAILS },
  });

  console.log(
    `✅ Removed ${result.deletedCount} dummy participant account(s)`,
  );
}

async function seedDummyParticipants() {
  const users = getUsersCollection();
  const now = new Date();
  // Dummy accounts exist so they show up in participant pickers. They are not
  // meant for sign-in, so each run stores a fresh unknown password hash.
  const passwordHash = await bcrypt.hash(randomUUID(), 12);

  const result = await users.bulkWrite(
    DUMMY_PARTICIPANT_EMAILS.map((email, index) => ({
      updateOne: {
        filter: { email },
        update: {
          $set: {
            displayName: `Dummy Participant ${String(index + 1).padStart(2, "0")}`,
            passwordHash,
            role: USER_ROLES.DOSEN,
            isActive: true,
            mustChangePassword: false,
            tokenVersion: 0,
            lastLoginAt: null,
            updatedAt: now,
          },
          $setOnInsert: { email, createdAt: now },
        },
        upsert: true,
      },
    })),
  );

  console.log(
    `✅ Seeded ${DUMMY_PARTICIPANT_EMAILS.length} active dummy participants (${result.upsertedCount} new, ${result.modifiedCount} updated)`,
  );
  console.log(
    `   Emails: ${DUMMY_PARTICIPANT_EMAILS[0]} to ${DUMMY_PARTICIPANT_EMAILS[DUMMY_PARTICIPANT_EMAILS.length - 1]}`,
  );
}

async function main() {
  assertAllowedEnvironment();
  await connectDatabase();

  if (process.argv.includes("--clean")) {
    await cleanDummyParticipants();
    return;
  }

  await seedDummyParticipants();
}

if (basename(process.argv[1] ?? "") === "seed-dummy-participants.ts") {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error("❌ Failed to seed dummy participants:", error);
      process.exit(1);
    });
}
