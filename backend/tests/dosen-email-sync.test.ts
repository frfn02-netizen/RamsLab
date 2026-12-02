import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ObjectId } from "mongodb";

import app from "../src/app.js";
import { connectDatabase } from "../src/config/database.js";
import { getDosenCollection } from "../src/modules/dosen/dosen.repository.js";
import { getUsersCollection } from "../src/modules/users/user.repository.js";
import {
  ensureTestUsers,
  signTestToken,
  TEST_ADMIN_USER_ID,
} from "./auth-fixture.js";

const OWNER_USER_ID = "00000000000000000000b001";
const SECOND_USER_ID = "00000000000000000000b002";
// Deliberately left without a matching `users` document to emulate an orphaned
// `dosen.userId` reference from legacy data.
const ORPHAN_USER_ID = "00000000000000000000b003";

const EMPLOYEE_PREFIX = "vitest-email-sync";

let adminToken = "";
let firstDosenId = "";

const ownerUserId = new ObjectId(OWNER_USER_ID);
const secondUserId = new ObjectId(SECOND_USER_ID);

function adminCookie() {
  return `rams_access_token=${adminToken}`;
}

async function createDosen(input: {
  userId: string;
  employeeId: string;
  email: string;
  fullName: string;
}) {
  return request(app)
    .post("/api/dosen")
    .set("Cookie", adminCookie())
    .send({
      ...input,
      specialization: [],
    });
}

beforeAll(async () => {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is required for dosen email sync tests");
  }

  await connectDatabase();
  await ensureTestUsers();
  adminToken = signTestToken(TEST_ADMIN_USER_ID, "ADMIN");

  await getDosenCollection().deleteMany({
    employeeId: { $regex: `^${EMPLOYEE_PREFIX}` },
  });
  await getUsersCollection().deleteMany({
    _id: { $in: [ownerUserId, secondUserId] },
  });

  const now = new Date();
  await getUsersCollection().insertMany([
    {
      _id: ownerUserId,
      email: "vitest.email.owner@test.local",
      passwordHash: "not-used-by-tests",
      role: "DOSEN",
      isActive: true,
      tokenVersion: 0,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: secondUserId,
      email: "vitest.email.taken@test.local",
      passwordHash: "not-used-by-tests",
      role: "DOSEN",
      isActive: true,
      tokenVersion: 0,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    },
  ]);
});

afterAll(async () => {
  await getDosenCollection().deleteMany({
    employeeId: { $regex: `^${EMPLOYEE_PREFIX}` },
  });
  await getUsersCollection().deleteMany({
    _id: { $in: [ownerUserId, secondUserId] },
  });
});

describe("Dosen email synchronization", () => {
  it("repairs drift and updates the linked user email", async () => {
    const createResponse = await createDosen({
      userId: OWNER_USER_ID,
      employeeId: `${EMPLOYEE_PREFIX}-owner`,
      email: "vitest.email.owner@test.local",
      fullName: "Vitest Email Sync",
    });

    expect(createResponse.status).toBe(201);
    firstDosenId = createResponse.body.data._id;

    // Legacy drift: the account keeps a differently-cased address.
    await getUsersCollection().updateOne(
      { _id: ownerUserId },
      { $set: { email: "Vitest.Email.Owner@test.local" } },
    );

    const response = await request(app)
      .patch(`/api/dosen/${firstDosenId}`)
      .set("Cookie", adminCookie())
      .send({ email: "  Owner.New@Example.COM " });

    expect(response.status).toBe(200);
    expect(response.body.data.email).toBe("owner.new@example.com");

    const user = await getUsersCollection().findOne({ _id: ownerUserId });
    expect(user?.email).toBe("owner.new@example.com");
  });

  it("returns 409 and changes nothing when another user owns the email", async () => {
    const response = await request(app)
      .patch(`/api/dosen/${firstDosenId}`)
      .set("Cookie", adminCookie())
      .send({ email: "vitest.email.taken@test.local" });

    expect(response.status).toBe(409);
    expect(response.body.success).toBe(false);
    expect(response.body.message).toBe(
      "Email is already registered to another user account",
    );

    const dosen = await getDosenCollection().findOne({
      _id: new ObjectId(firstDosenId),
    });
    expect(dosen?.email).toBe("owner.new@example.com");

    const user = await getUsersCollection().findOne({ _id: ownerUserId });
    expect(user?.email).toBe("owner.new@example.com");
  });

  it("returns 409 when another lecturer profile owns the email", async () => {
    const secondProfile = await createDosen({
      userId: SECOND_USER_ID,
      employeeId: `${EMPLOYEE_PREFIX}-second`,
      email: "vitest.email.profile@test.local",
      fullName: "Vitest Email Second",
    });
    expect(secondProfile.status).toBe(201);

    const response = await request(app)
      .patch(`/api/dosen/${firstDosenId}`)
      .set("Cookie", adminCookie())
      .send({ email: "vitest.email.profile@test.local" });

    expect(response.status).toBe(409);
    expect(response.body.message).toBe(
      "A dosen with this email already exists",
    );

    const dosen = await getDosenCollection().findOne({
      _id: new ObjectId(firstDosenId),
    });
    expect(dosen?.email).toBe("owner.new@example.com");

    const user = await getUsersCollection().findOne({ _id: ownerUserId });
    expect(user?.email).toBe("owner.new@example.com");
  });

  it("updates a profile whose userId has no account", async () => {
    const now = new Date();
    const insert = await getDosenCollection().insertOne({
      userId: new ObjectId(ORPHAN_USER_ID),
      fullName: "Vitest Orphan Profile",
      employeeId: `${EMPLOYEE_PREFIX}-orphan`,
      specialization: [],
      email: "orphan.current@test.local",
      showNip: false,
      showNidn: false,
      showEmail: false,
      isPublic: false,
      createdAt: now,
      updatedAt: now,
    });

    const response = await request(app)
      .patch(`/api/dosen/${insert.insertedId.toHexString()}`)
      .set("Cookie", adminCookie())
      .send({ email: "orphan.next@test.local" });

    expect(response.status).toBe(200);
    expect(response.body.data.email).toBe("orphan.next@test.local");

    const user = await getUsersCollection().findOne({
      email: "orphan.next@test.local",
    });
    expect(user).toBeNull();
  });
});
