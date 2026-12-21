import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";

import app from "../src/app.js";
import { connectDatabase } from "../src/config/database.js";
import { getAlumniCollection } from "../src/modules/alumni/alumni.repository.js";
import { getMeetingsCollection } from "../src/modules/meetings/meeting.repository.js";
import { getUsersCollection } from "../src/modules/users/user.repository.js";
import type { User } from "../src/modules/users/user.types.js";
import {
  ensureTestUsers,
  restoreUserFixtures,
  signTestToken,
  snapshotUserFixtures,
  TEST_ADMIN_USER_ID,
  TEST_ALUMNI_USER_ID,
  TEST_DOSEN_USER_ID,
  type UserFixtureSnapshot,
} from "./auth-fixture.js";

const EMAIL_PREFIX = "vitest.ra.";
const TITLE_PREFIX = "vitest-ra-meeting";
const cookie = (token: string) => `rams_access_token=${token}`;

let adminToken = "";
let fixtures: UserFixtureSnapshot[] = [];
let seq = 0;

function tokenFor(id: ObjectId, role: User["role"], tokenVersion: number) {
  return jwt.sign(
    { userId: id.toString(), role, tokenVersion },
    process.env.JWT_SECRET!,
    { expiresIn: "1h", algorithm: "HS256", issuer: "rams-platform-api" },
  );
}

async function createAccount(
  role: User["role"],
  extra: Partial<User> = {},
) {
  seq += 1;
  const _id = new ObjectId();
  const now = new Date();
  const email = `${EMAIL_PREFIX}${role.toLowerCase()}.${Date.now()}.${seq}@test.local`;
  await getUsersCollection().insertOne({
    _id,
    email,
    passwordHash: "not-used-by-tests",
    role,
    isActive: true,
    mustChangePassword: false,
    tokenVersion: 0,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
    ...extra,
  });
  return { id: _id, email, token: signTestToken(_id.toString(), role) };
}

function meetingBody(picId: ObjectId, participantIds: ObjectId[] = []) {
  seq += 1;
  return {
    title: `${TITLE_PREFIX} ${seq}`,
    description: "Research Associate access check",
    clientName: "RAMS Test Client",
    mode: "ONLINE",
    meetingLink: "https://meet.google.com/abc-defg-hij",
    primaryPicIds: [picId.toString()],
    picIds: [picId.toString()],
    startAt: `2031-04-${String((seq % 27) + 1).padStart(2, "0")}T09:00:00.000Z`,
    endAt: `2031-04-${String((seq % 27) + 1).padStart(2, "0")}T10:00:00.000Z`,
    participantIds: participantIds.map(String),
  };
}

beforeAll(async () => {
  await connectDatabase();
  fixtures = await snapshotUserFixtures([
    TEST_ADMIN_USER_ID,
    TEST_DOSEN_USER_ID,
    TEST_ALUMNI_USER_ID,
  ]);
  adminToken = signTestToken(TEST_ADMIN_USER_ID, "ADMIN");
});

beforeEach(async () => {
  await ensureTestUsers();
});

afterEach(async () => {
  const ids = (
    await getUsersCollection()
      .find({ email: { $regex: `^${EMAIL_PREFIX.replace(/\./g, "\\.")}` } })
      .project({ _id: 1 })
      .toArray()
  ).map((user) => user._id);
  await getAlumniCollection().deleteMany({ userId: { $in: ids } });
  await getUsersCollection().deleteMany({ _id: { $in: ids } });
  await getMeetingsCollection().deleteMany({
    title: { $regex: `^${TITLE_PREFIX}` },
  });
});

afterAll(async () => {
  await restoreUserFixtures(fixtures);
});

describe("Research Associate role", () => {
  it("opens the meetings workspace and can create a meeting", async () => {
    const ra = await createAccount("RESEARCH_ASSOCIATE");

    const list = await request(app).get("/api/meetings").set("Cookie", cookie(ra.token));
    expect(list.status).toBe(200);

    const created = await request(app)
      .post("/api/meetings")
      .set("Cookie", cookie(ra.token))
      .send(meetingBody(ra.id));
    expect(created.status).toBe(201);
  });

  it("stays out of admin endpoints", async () => {
    const ra = await createAccount("RESEARCH_ASSOCIATE");
    for (const path of ["/api/users", "/api/dashboard", "/api/admin/test"]) {
      const response = await request(app).get(path).set("Cookie", cookie(ra.token));
      expect(response.status).toBe(403);
    }
  });

  it("can be created from the internal account form", async () => {
    seq += 1;
    const email = `${EMAIL_PREFIX}internal.${Date.now()}.${seq}@test.local`;
    const response = await request(app)
      .post("/api/users/internal")
      .set("Cookie", cookie(adminToken))
      .send({ fullName: "New Associate", email, role: "RESEARCH_ASSOCIATE" });
    expect(response.status).toBe(201);
    expect(response.body.data.role).toBe("RESEARCH_ASSOCIATE");
  });
});

describe("Alumni with the Research Associate add-on", () => {
  it("keeps the ALUMNI role and gains meetings access", async () => {
    const alumniRa = await createAccount("ALUMNI", { researchAssociate: true });

    const me = await request(app).get("/api/auth/me").set("Cookie", cookie(alumniRa.token));
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ role: "ALUMNI", researchAssociate: true });
    expect(me.body.user.permissions).toContain("meetings.access");
    expect(me.body.user.permissions).not.toContain("dashboard.read");

    const created = await request(app)
      .post("/api/meetings")
      .set("Cookie", cookie(alumniRa.token))
      .send(meetingBody(alumniRa.id));
    expect(created.status).toBe(201);

    const admin = await request(app).get("/api/users").set("Cookie", cookie(alumniRa.token));
    expect(admin.status).toBe(403);
  });

  it("rejects a plain alumni account from meetings", async () => {
    const alumni = await createAccount("ALUMNI");
    for (const path of ["/api/meetings", "/api/meetings/agenda", "/api/users/directory"]) {
      const response = await request(app).get(path).set("Cookie", cookie(alumni.token));
      expect(response.status).toBe(403);
    }
    const created = await request(app)
      .post("/api/meetings")
      .set("Cookie", cookie(alumni.token))
      .send(meetingBody(alumni.id));
    expect(created.status).toBe(403);
  });

  it("can be picked as PIC or participant, a plain alumni cannot", async () => {
    const alumniRa = await createAccount("ALUMNI", { researchAssociate: true });
    const ra = await createAccount("RESEARCH_ASSOCIATE");
    const plain = await createAccount("ALUMNI");
    const dosenToken = signTestToken(TEST_DOSEN_USER_ID, "DOSEN");

    const ok = await request(app)
      .post("/api/meetings")
      .set("Cookie", cookie(dosenToken))
      .send(meetingBody(alumniRa.id, [ra.id]));
    expect(ok.status).toBe(201);

    const rejected = await request(app)
      .post("/api/meetings")
      .set("Cookie", cookie(dosenToken))
      .send(meetingBody(new ObjectId(TEST_DOSEN_USER_ID), [plain.id]));
    expect(rejected.status).toBe(400);
  });

  it("appears in the meetings directory with the alumni profile name", async () => {
    const alumniRa = await createAccount("ALUMNI", { researchAssociate: true });
    await getAlumniCollection().insertOne({
      userId: alumniRa.id,
      fullName: "Alumna Associate",
      program: "S1",
    } as never);
    const plain = await createAccount("ALUMNI");

    const response = await request(app)
      .get("/api/users/directory")
      .set("Cookie", cookie(adminToken));
    expect(response.status).toBe(200);
    const byId = new Map(
      response.body.data.map((entry: { id: string; displayName: string }) => [
        entry.id,
        entry,
      ]),
    );
    expect(byId.get(alumniRa.id.toString())).toMatchObject({
      displayName: "Alumna Associate",
      role: "ALUMNI",
      researchAssociate: true,
    });
    expect(byId.has(plain.id.toString())).toBe(false);
  });
});

describe("Accounts menu and Research Associate", () => {
  it("toggles the add-on on an alumni account and revokes the old session", async () => {
    const alumni = await createAccount("ALUMNI");

    const on = await request(app)
      .patch(`/api/users/${alumni.id}`)
      .set("Cookie", cookie(adminToken))
      .send({ researchAssociate: true });
    expect(on.status).toBe(200);
    expect(on.body.data).toMatchObject({ role: "ALUMNI", researchAssociate: true });

    const stale = await request(app).get("/api/meetings").set("Cookie", cookie(alumni.token));
    expect(stale.status).toBe(401);

    const fresh = tokenFor(alumni.id, "ALUMNI", 1);
    expect(
      (await request(app).get("/api/meetings").set("Cookie", cookie(fresh))).status,
    ).toBe(200);

    const off = await request(app)
      .patch(`/api/users/${alumni.id}`)
      .set("Cookie", cookie(adminToken))
      .send({ researchAssociate: false });
    expect(off.status).toBe(200);
    expect(off.body.data.researchAssociate).toBe(false);

    const back = tokenFor(alumni.id, "ALUMNI", 2);
    expect(
      (await request(app).get("/api/meetings").set("Cookie", cookie(back))).status,
    ).toBe(403);
    expect(
      (await request(app).get("/api/auth/me").set("Cookie", cookie(back))).status,
    ).toBe(200);
  });

  it("offers the add-on to alumni only and the role to internal accounts only", async () => {
    const dosen = await createAccount("DOSEN");
    const addon = await request(app)
      .patch(`/api/users/${dosen.id}`)
      .set("Cookie", cookie(adminToken))
      .send({ researchAssociate: true });
    expect(addon.status).toBe(400);
    expect(addon.body.code).toBe("ALUMNI_ONLY_ADDON");

    const role = await request(app)
      .patch(`/api/users/${dosen.id}`)
      .set("Cookie", cookie(adminToken))
      .send({ role: "RESEARCH_ASSOCIATE" });
    expect(role.status).toBe(200);
    expect(role.body.data.role).toBe("RESEARCH_ASSOCIATE");

    const alumni = await createAccount("ALUMNI");
    const locked = await request(app)
      .patch(`/api/users/${alumni.id}`)
      .set("Cookie", cookie(adminToken))
      .send({ role: "RESEARCH_ASSOCIATE" });
    expect(locked.status).toBe(400);
    expect(locked.body.code).toBe("ALUMNI_ROLE_LOCKED");
  });

  it("filters Research Associates across the role and the add-on", async () => {
    const ra = await createAccount("RESEARCH_ASSOCIATE");
    const alumniRa = await createAccount("ALUMNI", { researchAssociate: true });
    await createAccount("ALUMNI");

    const response = await request(app)
      .get("/api/users")
      .query({ role: "RESEARCH_ASSOCIATE", search: EMAIL_PREFIX })
      .set("Cookie", cookie(adminToken));
    expect(response.status).toBe(200);
    expect(
      response.body.data.map((entry: { id: string }) => entry.id).sort(),
    ).toEqual([ra.id.toString(), alumniRa.id.toString()].sort());
  });

  it("ignores a stray add-on flag on a non-alumni account", async () => {
    const dosen = await createAccount("DOSEN", { researchAssociate: true });
    const me = await request(app).get("/api/auth/me").set("Cookie", cookie(dosen.token));
    expect(me.body.user.researchAssociate).toBe(false);
  });
});
