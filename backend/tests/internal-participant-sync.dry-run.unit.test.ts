import { ObjectId } from "mongodb";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  usersToArray: vi.fn(),
  usersFindOne: vi.fn(),
  usersUpdateOne: vi.fn(),
  usersInsertOne: vi.fn(),
  dosenToArray: vi.fn(),
  dosenUpdateOne: vi.fn(),
  close: vi.fn(),
}));

vi.mock("bcrypt", () => ({
  default: { hash: vi.fn().mockResolvedValue("$2b$12$test-hash") },
}));

vi.mock("../src/config/database.js", () => ({
  getDatabase: () => ({ client: { close: mocks.close } }),
}));

vi.mock("../src/modules/users/user.repository.js", () => ({
  getUsersCollection: () => ({
    find: () => ({ toArray: mocks.usersToArray }),
    findOne: mocks.usersFindOne,
    updateOne: mocks.usersUpdateOne,
    insertOne: mocks.usersInsertOne,
  }),
}));

vi.mock("../src/modules/dosen/dosen.repository.js", () => ({
  getDosenCollection: () => ({
    find: () => ({ toArray: mocks.dosenToArray }),
    updateOne: mocks.dosenUpdateOne,
  }),
}));

import { runInternalParticipantSync } from "../src/scripts/internal-participant-sync.js";

describe("internal participant sync dry run", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.usersFindOne.mockResolvedValue(null);
    mocks.usersUpdateOne.mockResolvedValue({ modifiedCount: 1 });
    mocks.usersInsertOne.mockImplementation(async () => ({
      insertedId: new ObjectId(),
    }));
    mocks.dosenUpdateOne.mockResolvedValue({ modifiedCount: 1 });
  });

  it("previews updates and creates without any database write", async () => {
    const ketutId = new ObjectId();
    const fadillaId = new ObjectId();
    const putuId = new ObjectId();
    mocks.usersToArray.mockResolvedValue([
      {
        _id: ketutId,
        email: "ketutbuda@gmail.com",
        displayName: "K. Buda",
        role: "DOSEN",
        isActive: true,
      },
      {
        _id: fadillaId,
        email: "fadilla@its.ac.id",
        displayName: "Fadilla Indrayuni P., PhD.",
        role: "DOSEN",
        isActive: true,
      },
      {
        _id: putuId,
        email: "rahwidhi@gmail.com",
        displayName: "Putu Widhi, ST.",
        role: "DOSEN",
        isActive: true,
      },
    ]);
    mocks.dosenToArray.mockResolvedValue([
      { userId: fadillaId, fullName: "Fadilla Indrayuni P., PhD." },
      { userId: putuId, fullName: "Putu Widhi, ST." },
    ]);

    const result = await runInternalParticipantSync({ dryRun: true });

    expect(result.dryRun).toBe(true);
    expect(mocks.usersUpdateOne).not.toHaveBeenCalled();
    expect(mocks.usersInsertOne).not.toHaveBeenCalled();
    expect(mocks.dosenUpdateOne).not.toHaveBeenCalled();

    const byName = new Map(result.rows.map((row) => [row.fullName, row]));
    const ketut = byName.get("Prof. Ketut Buda Artana");
    expect(ketut?.action).toBe("updated");
    expect(ketut?.email).toBe("ketutbuda@gmail.com");
    expect(ketut?.changes.join(" ")).toContain("displayName");

    expect(byName.get("Fadilla Indrayuni P., PhD.")?.action).toBe("unchanged");
    expect(byName.get("Putu Widhi, ST.")?.action).toBe("unchanged");

    const danuja = byName.get("Danuja Wijayanto, MSc.");
    expect(danuja?.action).toBe("created");
    expect(danuja?.email).toBe("danujawijayanto@rams.local");
    expect(result.updated).toBe(1);
    expect(result.created).toBe(9);
    expect(result.unchanged).toBe(2);
  });

  it("updates a case-variant existing fallback email instead of creating", async () => {
    const existingId = new ObjectId();
    mocks.usersToArray.mockResolvedValue([]);
    mocks.dosenToArray.mockResolvedValue([]);
    mocks.usersFindOne.mockImplementation(async (query: { email?: { $regex?: string } }) => {
      if (query.email?.$regex?.includes("danujawijayanto")) {
        return {
          _id: existingId,
          email: "Danuja.Wijayanto@RAMS.local",
          displayName: "Old Name",
          role: "DOSEN",
          isActive: true,
        };
      }
      return null;
    });

    const result = await runInternalParticipantSync({ dryRun: true });

    const danuja = result.rows.find(
      (row) => row.fullName === "Danuja Wijayanto, MSc.",
    );
    expect(danuja?.action).toBe("updated");
    expect(danuja?.changes.join(" ")).toContain("displayName");
    expect(mocks.usersInsertOne).not.toHaveBeenCalled();
    expect(mocks.usersUpdateOne).not.toHaveBeenCalled();
  });

  it("performs writes only when dry-run is not enabled", async () => {
    mocks.usersToArray.mockResolvedValue([]);
    mocks.dosenToArray.mockResolvedValue([]);

    const result = await runInternalParticipantSync();

    expect(result.dryRun).toBe(false);
    expect(mocks.usersInsertOne).toHaveBeenCalledTimes(12);
    expect(mocks.usersUpdateOne).not.toHaveBeenCalled();
  });
});
