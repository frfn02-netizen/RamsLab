import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { ObjectId } from "mongodb";

import app from "../src/app.js";
import { connectDatabase } from "../src/config/database.js";
import { getAuthAuditCollection } from "../src/modules/auth/auth.audit.js";
import { getAlumniCollection } from "../src/modules/alumni/alumni.repository.js";
import { getDosenCollection } from "../src/modules/dosen/dosen.repository.js";
import { getMeetingsCollection } from "../src/modules/meetings/meeting.repository.js";
import { getUsersCollection } from "../src/modules/users/user.repository.js";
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

const EMAIL_PREFIX = "vitest.useradmin.";
const MEETING_PREFIX = "vitest-useradmin-";
const cookie = (token: string) => `rams_access_token=${token}`;

let adminToken = "";
let dosenToken = "";
let alumniToken = "";
let fixtures: UserFixtureSnapshot[] = [];
let seq = 0;

async function createAccount(
  role: "ADMIN" | "DOSEN" | "ALUMNI",
  overrides: { displayName?: string; isActive?: boolean } = {},
) {
  seq += 1;
  const _id = new ObjectId();
  const now = new Date();
  const email = `${EMAIL_PREFIX}${role.toLowerCase()}.${Date.now()}.${seq}@test.local`;
  await getUsersCollection().insertOne({
    _id,
    email,
    displayName: overrides.displayName,
    passwordHash: "not-used-by-tests",
    role,
    isActive: overrides.isActive ?? true,
    mustChangePassword: false,
    tokenVersion: 0,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
  });
  return { id: _id, email, token: signTestToken(_id.toString(), role) };
}

async function insertMeeting(fields: {
  startOffsetHours: number;
  createdBy: ObjectId;
  primaryPicIds: ObjectId[];
  picIds: ObjectId[];
  participantIds: ObjectId[];
}) {
  const now = Date.now();
  const startAt = new Date(now + fields.startOffsetHours * 3_600_000);
  const result = await getMeetingsCollection().insertOne({
    title: `${MEETING_PREFIX}${seq}`,
    description: "",
    startAt,
    endAt: new Date(startAt.getTime() + 3_600_000),
    createdBy: fields.createdBy,
    primaryPicIds: fields.primaryPicIds,
    picIds: fields.picIds,
    participantIds: fields.participantIds,
    meetingLink: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return result.insertedId;
}

beforeAll(async () => {
  await connectDatabase();
  fixtures = await snapshotUserFixtures([
    TEST_ADMIN_USER_ID,
    TEST_DOSEN_USER_ID,
    TEST_ALUMNI_USER_ID,
  ]);
  adminToken = signTestToken(TEST_ADMIN_USER_ID, "ADMIN");
  dosenToken = signTestToken(TEST_DOSEN_USER_ID, "DOSEN");
  alumniToken = signTestToken(TEST_ALUMNI_USER_ID, "ALUMNI");
});

beforeEach(async () => {
  await ensureTestUsers();
});

afterEach(async () => {
  const users = await getUsersCollection()
    .find({ email: { $regex: `^${EMAIL_PREFIX.replace(/\./g, "\\.")}` } })
    .project({ _id: 1 })
    .toArray();
  const ids = users.map((user) => user._id);
  await getDosenCollection().deleteMany({ userId: { $in: ids } });
  await getAlumniCollection().deleteMany({ userId: { $in: ids } });
  await getUsersCollection().deleteMany({ _id: { $in: ids } });
  await getMeetingsCollection().deleteMany({
    title: { $regex: `^${MEETING_PREFIX}` },
  });
});

afterAll(async () => {
  await getAuthAuditCollection().deleteMany({
    targetEmail: { $regex: `^${EMAIL_PREFIX.replace(/\./g, "\\.")}` },
  });
  await restoreUserFixtures(fixtures);
});

describe("admin user management authorization", () => {
  const someId = new ObjectId().toString();
  const routes = [
    ["get", "/api/users"],
    ["get", `/api/users/${someId}/deletion-impact`],
    ["patch", `/api/users/${someId}`],
    ["post", `/api/users/${someId}/deactivate`],
    ["delete", `/api/users/${someId}`],
  ] as const;

  it.each(routes)("rejects unauthenticated %s %s", async (method, path) => {
    const response = await request(app)[method](path).send({ isActive: false });
    expect(response.status).toBe(401);
  });

  it.each(routes)("rejects DOSEN on %s %s", async (method, path) => {
    const response = await request(app)
      [method](path)
      .set("Cookie", cookie(dosenToken))
      .send({ isActive: false });
    expect(response.status).toBe(403);
  });

  it.each(routes)("rejects ALUMNI on %s %s", async (method, path) => {
    const response = await request(app)
      [method](path)
      .set("Cookie", cookie(alumniToken))
      .send({ isActive: false });
    expect(response.status).toBe(403);
  });

  it("does not let a DOSEN delete another account", async () => {
    const target = await createAccount("DOSEN");
    const response = await request(app)
      .delete(`/api/users/${target.id}`)
      .set("Cookie", cookie(dosenToken));
    expect(response.status).toBe(403);
    expect(await getUsersCollection().findOne({ _id: target.id })).not.toBeNull();
  });
});

describe("GET /api/users", () => {
  it("lists accounts without password hashes and searches by email", async () => {
    const target = await createAccount("DOSEN", { displayName: "Searchable Person" });
    const response = await request(app)
      .get("/api/users")
      .query({ search: target.email.toUpperCase() })
      .set("Cookie", cookie(adminToken));

    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body.total).toBe(1);
    expect(response.body.data[0]).toMatchObject({
      id: target.id.toString(),
      email: target.email,
      displayName: "Searchable Person",
      role: "DOSEN",
      isActive: true,
      linkedProfile: null,
      isSelf: false,
    });
    expect(JSON.stringify(response.body)).not.toContain("passwordHash");
  });

  it("finds an account by its lecturer profile name", async () => {
    const target = await createAccount("DOSEN");
    await getDosenCollection().insertOne({
      userId: target.id,
      fullName: `Profilename ${seq} Unik`,
      specialization: [],
      showNip: false,
      showNidn: false,
      showEmail: false,
    } as never);

    const response = await request(app)
      .get("/api/users")
      .query({ search: `profilename ${seq}` })
      .set("Cookie", cookie(adminToken));

    expect(response.status).toBe(200);
    expect(response.body.data.map((u: { id: string }) => u.id)).toEqual([
      target.id.toString(),
    ]);
    expect(response.body.data[0].linkedProfile).toBe("DOSEN");
  });

  it("treats regex characters in the search as plain text", async () => {
    const response = await request(app)
      .get("/api/users")
      .query({ search: ".*" })
      .set("Cookie", cookie(adminToken));
    expect(response.status).toBe(200);
    expect(response.body.total).toBe(0);
  });

  it("filters by role and status and validates the query", async () => {
    await createAccount("DOSEN", { isActive: false });
    const response = await request(app)
      .get("/api/users")
      .query({ role: "DOSEN", status: "inactive", search: EMAIL_PREFIX })
      .set("Cookie", cookie(adminToken));
    expect(response.status).toBe(200);
    expect(response.body.total).toBe(1);
    expect(response.body.data[0].isActive).toBe(false);

    const invalid = await request(app)
      .get("/api/users")
      .query({ role: "ROOT" })
      .set("Cookie", cookie(adminToken));
    expect(invalid.status).toBe(400);
  });

  it("marks the caller's own account", async () => {
    const response = await request(app)
      .get("/api/users")
      .query({ search: "vitest.admin@test.local" })
      .set("Cookie", cookie(adminToken));
    expect(response.body.data[0].isSelf).toBe(true);
  });
});

describe("PATCH /api/users/:id", () => {
  it("changes the role and revokes the account's current session", async () => {
    const target = await createAccount("DOSEN");
    const before = await request(app).get("/api/auth/me").set("Cookie", cookie(target.token));
    expect(before.status).toBe(200);

    const response = await request(app)
      .patch(`/api/users/${target.id}`)
      .set("Cookie", cookie(adminToken))
      .send({ role: "ADMIN" });

    expect(response.status).toBe(200);
    expect(response.body.data.role).toBe("ADMIN");
    const stored = await getUsersCollection().findOne({ _id: target.id });
    expect(stored?.role).toBe("ADMIN");
    expect(stored?.tokenVersion).toBe(1);

    const after = await request(app).get("/api/auth/me").set("Cookie", cookie(target.token));
    expect(after.status).toBe(401);

    const audit = await getAuthAuditCollection().findOne({
      targetUserId: target.id,
      action: "ADMIN_USER_ROLE_CHANGED",
    });
    expect(audit?.details).toEqual({ from: "DOSEN", to: "ADMIN" });
  });

  it("reactivates an inactive account", async () => {
    const target = await createAccount("DOSEN", { isActive: false });
    const response = await request(app)
      .patch(`/api/users/${target.id}`)
      .set("Cookie", cookie(adminToken))
      .send({ isActive: true });
    expect(response.status).toBe(200);
    expect(response.body.data.isActive).toBe(true);
  });

  it("does not bump tokenVersion when nothing changes", async () => {
    const target = await createAccount("DOSEN");
    const response = await request(app)
      .patch(`/api/users/${target.id}`)
      .set("Cookie", cookie(adminToken))
      .send({ role: "DOSEN", isActive: true });
    expect(response.status).toBe(200);
    expect((await getUsersCollection().findOne({ _id: target.id }))?.tokenVersion).toBe(0);
  });

  it("blocks the admin from demoting or deactivating themself", async () => {
    for (const body of [{ role: "DOSEN" }, { isActive: false }]) {
      const response = await request(app)
        .patch(`/api/users/${TEST_ADMIN_USER_ID}`)
        .set("Cookie", cookie(adminToken))
        .send(body);
      expect(response.status).toBe(400);
      expect(response.body.code).toBe("SELF_ACTION");
    }
    const self = await getUsersCollection().findOne({
      _id: new ObjectId(TEST_ADMIN_USER_ID),
    });
    expect(self).toMatchObject({ role: "ADMIN", isActive: true });
  });

  it("keeps alumni accounts on the ALUMNI role", async () => {
    const target = await createAccount("ALUMNI");
    const response = await request(app)
      .patch(`/api/users/${target.id}`)
      .set("Cookie", cookie(adminToken))
      .send({ role: "ADMIN" });
    expect(response.status).toBe(400);
    expect(response.body.code).toBe("ALUMNI_ROLE_LOCKED");
    expect((await getUsersCollection().findOne({ _id: target.id }))?.role).toBe("ALUMNI");
  });

  it("rejects extra fields and bad ids", async () => {
    const target = await createAccount("DOSEN");
    const extra = await request(app)
      .patch(`/api/users/${target.id}`)
      .set("Cookie", cookie(adminToken))
      .send({ isActive: true, email: "evil@test.local" });
    expect(extra.status).toBe(400);

    const badId = await request(app)
      .patch("/api/users/not-an-id")
      .set("Cookie", cookie(adminToken))
      .send({ isActive: false });
    expect(badId.status).toBe(400);

    const missing = await request(app)
      .patch(`/api/users/${new ObjectId()}`)
      .set("Cookie", cookie(adminToken))
      .send({ isActive: false });
    expect(missing.status).toBe(404);
  });
});

describe("POST /api/users/:id/deactivate", () => {
  it("deactivates the account and ends its session", async () => {
    const target = await createAccount("DOSEN");
    const response = await request(app)
      .post(`/api/users/${target.id}/deactivate`)
      .set("Cookie", cookie(adminToken));

    expect(response.status).toBe(200);
    expect(response.body.data.isActive).toBe(false);
    const after = await request(app).get("/api/auth/me").set("Cookie", cookie(target.token));
    expect(after.status).toBe(401);
  });

  it("can deactivate another admin while one admin remains", async () => {
    const target = await createAccount("ADMIN");
    const response = await request(app)
      .post(`/api/users/${target.id}/deactivate`)
      .set("Cookie", cookie(adminToken));
    expect(response.status).toBe(200);
  });

  it("blocks self-deactivation", async () => {
    const response = await request(app)
      .post(`/api/users/${TEST_ADMIN_USER_ID}/deactivate`)
      .set("Cookie", cookie(adminToken));
    expect(response.status).toBe(400);
    expect(response.body.code).toBe("SELF_ACTION");
  });
});

describe("DELETE /api/users/:id", () => {
  it("deletes the account and removes it from meeting lists", async () => {
    const target = await createAccount("DOSEN");
    const colleague = await createAccount("DOSEN");
    const admin = new ObjectId(TEST_ADMIN_USER_ID);

    const pastMeeting = await insertMeeting({
      startOffsetHours: -48,
      createdBy: target.id,
      primaryPicIds: [target.id],
      picIds: [target.id],
      participantIds: [target.id, colleague.id],
    });
    const upcomingShared = await insertMeeting({
      startOffsetHours: 48,
      createdBy: admin,
      primaryPicIds: [target.id, colleague.id],
      picIds: [target.id, colleague.id],
      participantIds: [target.id, colleague.id],
    });

    const impact = await request(app)
      .get(`/api/users/${target.id}/deletion-impact`)
      .set("Cookie", cookie(adminToken));
    expect(impact.status).toBe(200);
    expect(impact.body.data).toMatchObject({
      canDelete: true,
      blockers: [],
      meetings: { total: 2, upcoming: 1, created: 1, blocking: [] },
    });

    const response = await request(app)
      .delete(`/api/users/${target.id}`)
      .set("Cookie", cookie(adminToken));

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      id: target.id.toString(),
      email: target.email,
      meetingsUpdated: 2,
    });
    expect(await getUsersCollection().findOne({ _id: target.id })).toBeNull();

    const past = await getMeetingsCollection().findOne({ _id: pastMeeting });
    expect(past?.participantIds.map(String)).toEqual([colleague.id.toString()]);
    expect(past?.primaryPicIds).toEqual([]);
    expect(past?.createdBy.toString()).toBe(target.id.toString());

    const upcoming = await getMeetingsCollection().findOne({ _id: upcomingShared });
    expect(upcoming?.primaryPicIds?.map(String)).toEqual([colleague.id.toString()]);
    expect(upcoming?.picIds?.map(String)).toEqual([colleague.id.toString()]);
    expect(upcoming?.participantIds.map(String)).toEqual([colleague.id.toString()]);

    const after = await request(app).get("/api/auth/me").set("Cookie", cookie(target.token));
    expect(after.status).toBe(401);

    const audit = await getAuthAuditCollection().findOne({
      targetUserId: target.id,
      action: "ADMIN_USER_DELETED",
    });
    expect(audit?.targetEmail).toBe(target.email);
  });

  it("refuses while the account is the only PIC of an upcoming meeting", async () => {
    const target = await createAccount("DOSEN");
    await insertMeeting({
      startOffsetHours: 24,
      createdBy: new ObjectId(TEST_ADMIN_USER_ID),
      primaryPicIds: [target.id],
      picIds: [target.id],
      participantIds: [target.id],
    });

    const impact = await request(app)
      .get(`/api/users/${target.id}/deletion-impact`)
      .set("Cookie", cookie(adminToken));
    expect(impact.body.data.canDelete).toBe(false);
    expect(impact.body.data.meetings.blocking).toHaveLength(1);

    const response = await request(app)
      .delete(`/api/users/${target.id}`)
      .set("Cookie", cookie(adminToken));
    expect(response.status).toBe(409);
    expect(response.body.code).toBe("SOLE_MEETING_PIC");
    expect(await getUsersCollection().findOne({ _id: target.id })).toMatchObject({
      isActive: true,
      tokenVersion: 0,
    });
  });

  it("refuses while a lecturer profile is linked", async () => {
    const target = await createAccount("DOSEN");
    await getDosenCollection().insertOne({
      userId: target.id,
      fullName: "Linked Lecturer",
      specialization: [],
      showNip: false,
      showNidn: false,
      showEmail: false,
    } as never);

    const response = await request(app)
      .delete(`/api/users/${target.id}`)
      .set("Cookie", cookie(adminToken));
    expect(response.status).toBe(409);
    expect(response.body.code).toBe("LINKED_PROFILE");
    expect(response.body.errors[0].message).toContain("Lecturers menu");
    expect(await getUsersCollection().findOne({ _id: target.id })).not.toBeNull();
  });

  it("blocks the admin from deleting their own account", async () => {
    const response = await request(app)
      .delete(`/api/users/${TEST_ADMIN_USER_ID}`)
      .set("Cookie", cookie(adminToken));
    expect(response.status).toBe(409);
    expect(response.body.code).toBe("SELF_ACTION");
    expect(
      await getUsersCollection().findOne({ _id: new ObjectId(TEST_ADMIN_USER_ID) }),
    ).not.toBeNull();
  });

  it("deletes another admin account when an admin remains", async () => {
    const target = await createAccount("ADMIN");
    const response = await request(app)
      .delete(`/api/users/${target.id}`)
      .set("Cookie", cookie(adminToken));
    expect(response.status).toBe(200);
    expect(await getUsersCollection().findOne({ _id: target.id })).toBeNull();
  });

  it("returns 404 for an unknown account and 400 for a bad id", async () => {
    const missing = await request(app)
      .delete(`/api/users/${new ObjectId()}`)
      .set("Cookie", cookie(adminToken));
    expect(missing.status).toBe(404);
    const bad = await request(app)
      .delete("/api/users/xyz")
      .set("Cookie", cookie(adminToken));
    expect(bad.status).toBe(400);
  });
});
