import { describe, expect, it } from "vitest";
import { ObjectId } from "mongodb";

import {
  checkAccountDeletion,
  checkAccountUpdate,
} from "../src/modules/users/user-admin.policy.js";
import { meetingLosesAllPics } from "../src/modules/meetings/meeting.repository.js";
import { adminUserUpdateSchema } from "../src/modules/users/user.schema.js";

const ACTOR = "00000000000000000000b001";
const OTHER = "00000000000000000000b002";

describe("checkAccountUpdate", () => {
  it("blocks an admin from demoting or deactivating their own account", () => {
    const self = { id: ACTOR, role: "ADMIN" as const, isActive: true };
    expect(checkAccountUpdate(ACTOR, self, { role: "DOSEN" }, 3)?.code).toBe(
      "SELF_ACTION",
    );
    expect(checkAccountUpdate(ACTOR, self, { isActive: false }, 3)?.code).toBe(
      "SELF_ACTION",
    );
  });

  it("allows no-op changes on the actor's own account", () => {
    const self = { id: ACTOR, role: "ADMIN" as const, isActive: true };
    expect(
      checkAccountUpdate(ACTOR, self, { role: "ADMIN", isActive: true }, 0),
    ).toBeNull();
  });

  it("keeps the ALUMNI role locked", () => {
    const alumni = { id: OTHER, role: "ALUMNI" as const, isActive: true };
    expect(checkAccountUpdate(ACTOR, alumni, { role: "DOSEN" }, 1)?.code).toBe(
      "ALUMNI_ROLE_LOCKED",
    );
    expect(checkAccountUpdate(ACTOR, alumni, { isActive: false }, 1)).toBeNull();
  });

  it("refuses to remove the last active admin", () => {
    const admin = { id: OTHER, role: "ADMIN" as const, isActive: true };
    expect(checkAccountUpdate(ACTOR, admin, { role: "DOSEN" }, 0)?.code).toBe(
      "LAST_ADMIN",
    );
    expect(checkAccountUpdate(ACTOR, admin, { isActive: false }, 0)?.code).toBe(
      "LAST_ADMIN",
    );
    expect(checkAccountUpdate(ACTOR, admin, { role: "DOSEN" }, 1)).toBeNull();
  });

  it("does not count an inactive admin as one being removed", () => {
    const inactiveAdmin = { id: OTHER, role: "ADMIN" as const, isActive: false };
    expect(
      checkAccountUpdate(ACTOR, inactiveAdmin, { role: "DOSEN" }, 0),
    ).toBeNull();
  });
});

describe("checkAccountDeletion", () => {
  const base = {
    actorId: ACTOR,
    target: { id: OTHER, role: "DOSEN" as const, isActive: true },
    otherActiveAdmins: 1,
    linkedProfile: null,
    soleMeetingPicCount: 0,
  };

  it("allows deleting a plain account", () => {
    expect(checkAccountDeletion(base)).toEqual([]);
  });

  it("lists every reason a deletion is blocked", () => {
    const codes = checkAccountDeletion({
      ...base,
      actorId: OTHER,
      target: { id: OTHER, role: "ADMIN", isActive: true },
      otherActiveAdmins: 0,
      linkedProfile: "DOSEN",
      soleMeetingPicCount: 2,
    }).map((violation) => violation.code);
    expect(codes).toEqual([
      "SELF_ACTION",
      "LAST_ADMIN",
      "LINKED_PROFILE",
      "SOLE_MEETING_PIC",
    ]);
  });

  it("points alumni-linked accounts to the Alumni menu", () => {
    const [violation] = checkAccountDeletion({ ...base, linkedProfile: "ALUMNI" });
    expect(violation.code).toBe("LINKED_PROFILE");
    expect(violation.message).toContain("Alumni menu");
  });
});

describe("meetingLosesAllPics", () => {
  const user = new ObjectId();
  const other = new ObjectId();

  it("flags a meeting where the user is the only primary PIC", () => {
    expect(
      meetingLosesAllPics(
        { primaryPicIds: [user], picIds: [user, other] },
        user,
      ),
    ).toBe(true);
  });

  it("flags a meeting where the user is the only PIC", () => {
    expect(meetingLosesAllPics({ picIds: [user] }, user)).toBe(true);
  });

  it("reads the legacy single primaryPicId", () => {
    expect(
      meetingLosesAllPics({ primaryPicId: user, picIds: [user, other] }, user),
    ).toBe(true);
  });

  it("passes when another PIC remains", () => {
    expect(
      meetingLosesAllPics(
        { primaryPicIds: [user, other], picIds: [user, other] },
        user,
      ),
    ).toBe(false);
  });

  it("passes when the user is not a PIC at all", () => {
    expect(meetingLosesAllPics({ primaryPicIds: [other], picIds: [other] }, user)).toBe(
      false,
    );
    expect(meetingLosesAllPics({}, user)).toBe(false);
  });
});

describe("adminUserUpdateSchema", () => {
  it("rejects unknown fields so passwords or emails cannot ride along", () => {
    expect(
      adminUserUpdateSchema.safeParse({ isActive: true, passwordHash: "x" })
        .success,
    ).toBe(false);
  });

  it("rejects an empty body and the ALUMNI role", () => {
    expect(adminUserUpdateSchema.safeParse({}).success).toBe(false);
    expect(adminUserUpdateSchema.safeParse({ role: "ALUMNI" }).success).toBe(
      false,
    );
  });
});

describe("Research Associate access", () => {
  it("grants meetings to the role and to alumni with the add-on only", async () => {
    const { hasMeetingAccess, effectivePermissions } = await import(
      "../src/modules/users/user.access.js"
    );
    expect(hasMeetingAccess({ role: "RESEARCH_ASSOCIATE" })).toBe(true);
    expect(hasMeetingAccess({ role: "ALUMNI", researchAssociate: true })).toBe(true);
    expect(hasMeetingAccess({ role: "ALUMNI" })).toBe(false);
    expect(
      effectivePermissions({ role: "ALUMNI", researchAssociate: true }),
    ).toContain("meetings.create");
    expect(
      effectivePermissions({ role: "DOSEN", researchAssociate: true }),
    ).toEqual([]);
  });

  it("sends reminders to Research Associates but not to plain alumni", async () => {
    const { filterEligibleReminderRecipients } = await import(
      "../src/modules/meeting-reminders/meeting-reminder.recipients.js"
    );
    const make = (role: "ALUMNI" | "RESEARCH_ASSOCIATE", researchAssociate?: boolean) => ({
      _id: new ObjectId(),
      email: `${role.toLowerCase()}${researchAssociate ? ".ra" : ""}@test.local`,
      role,
      isActive: true,
      researchAssociate,
    });
    const recipients = filterEligibleReminderRecipients([
      make("RESEARCH_ASSOCIATE"),
      make("ALUMNI", true),
      make("ALUMNI"),
    ]);
    expect(recipients.map((recipient) => recipient.email).sort()).toEqual([
      "alumni.ra@test.local",
      "research_associate@test.local",
    ]);
  });

  it("blocks the add-on on non-alumni accounts", () => {
    const dosen = { id: OTHER, role: "DOSEN" as const, isActive: true };
    expect(
      checkAccountUpdate(ACTOR, dosen, { researchAssociate: true }, 1)?.code,
    ).toBe("ALUMNI_ONLY_ADDON");
    const alumni = { id: OTHER, role: "ALUMNI" as const, isActive: true };
    expect(checkAccountUpdate(ACTOR, alumni, { researchAssociate: true }, 1)).toBeNull();
  });
});
