import { describe, expect, it } from "vitest";

import {
  INTERNAL_PARTICIPANT_TARGETS,
  fallbackEmailForTarget,
  participantMatchesTarget,
  type InternalParticipantTarget,
} from "../src/scripts/internal-participant-sync.js";

function target(fullName: string): InternalParticipantTarget {
  const found = INTERNAL_PARTICIPANT_TARGETS.find(
    (entry) => entry.fullName === fullName,
  );
  if (!found) throw new Error(`Missing sync target: ${fullName}`);
  return found;
}

describe("internal participant sync targets", () => {
  it("uses the exact approved display names", () => {
    expect(INTERNAL_PARTICIPANT_TARGETS.map((entry) => entry.fullName)).toEqual([
      "Danuja Wijayanto, MSc.",
      "Dr. Dwi Suasti A.",
      "Thariq Arafatul Akbar, MT.",
      "IG Manik Sukanegara, PhD.",
      "Fadilla Indrayuni P., PhD.",
      "Prof. Ketut Buda Artana",
      "Dr. Eng. Dhimas Widhi Handani",
      "Dr. Emmy Pratiwi",
      "Prof. I Made Ariana",
      "Dr. Hayy Nur Abdillah",
      "AAB Dinariyana Dwi P., PhD.",
      "Putu Widhi, ST.",
    ]);
  });

  it("matches accounts by email prefix", () => {
    expect(
      participantMatchesTarget(
        { email: "danujawijayanto@example.com" },
        target("Danuja Wijayanto, MSc."),
      ),
    ).toBe(true);
    expect(
      participantMatchesTarget(
        { email: "dwi.suasti@example.com" },
        target("Dr. Dwi Suasti A."),
      ),
    ).toBe(true);
  });

  it("matches accounts by display name and linked profile name", () => {
    expect(
      participantMatchesTarget(
        { email: "someone@example.com", displayName: "Bu Dilla" },
        target("Fadilla Indrayuni P., PhD."),
      ),
    ).toBe(true);
    expect(
      participantMatchesTarget(
        {
          email: "someone@example.com",
          profileName: "Prof. Ketut Buda Artana",
        },
        target("Prof. Ketut Buda Artana"),
      ),
    ).toBe(true);
  });

  it("does not match unrelated accounts", () => {
    expect(
      participantMatchesTarget(
        { email: "student@example.com", displayName: "Marine Student" },
        target("Dr. Emmy Pratiwi"),
      ),
    ).toBe(false);
    expect(
      participantMatchesTarget(
        { email: "madeleine@example.com", displayName: "Madeleine Student" },
        target("Prof. I Made Ariana"),
      ),
    ).toBe(false);
  });

  it("matches real production ITS and Gmail addresses", () => {
    const cases: Array<[string, string]> = [
      ["dinariyana@yahoo.com", "AAB Dinariyana Dwi P., PhD."],
      ["ketutbuda@gmail.com", "Prof. Ketut Buda Artana"],
      ["fadilla@its.ac.id", "Fadilla Indrayuni P., PhD."],
      ["rahwidhi@gmail.com", "Putu Widhi, ST."],
    ];
    for (const [email, fullName] of cases) {
      expect(
        participantMatchesTarget({ email }, target(fullName)),
        `${email} should match ${fullName}`,
      ).toBe(true);
    }
  });

  it("does not cross-match real addresses to a different participant", () => {
    const cases: Array<[string, string]> = [
      ["dinariyana@yahoo.com", "AAB Dinariyana Dwi P., PhD."],
      ["ketutbuda@gmail.com", "Prof. Ketut Buda Artana"],
      ["fadilla@its.ac.id", "Fadilla Indrayuni P., PhD."],
      ["rahwidhi@gmail.com", "Putu Widhi, ST."],
      ["ketut.buda@its.ac.id", "Prof. Ketut Buda Artana"],
      ["putu.widhi@its.ac.id", "Putu Widhi, ST."],
      ["i.made.ariana@its.ac.id", "Prof. I Made Ariana"],
    ];
    for (const [email, fullName] of cases) {
      const matches = INTERNAL_PARTICIPANT_TARGETS.filter((entry) =>
        participantMatchesTarget({ email }, entry),
      ).map((entry) => entry.fullName);
      expect(matches, `${email} matched ${matches.join(", ")}`).toEqual([
        fullName,
      ]);
    }
  });

  it("matches real addresses case-insensitively and by token", () => {
    expect(
      participantMatchesTarget(
        { email: "DINARIYANA@YAHOO.COM" },
        target("AAB Dinariyana Dwi P., PhD."),
      ),
    ).toBe(true);
    expect(
      participantMatchesTarget(
        { email: "ketut.buda@its.ac.id" },
        target("Prof. Ketut Buda Artana"),
      ),
    ).toBe(true);
    expect(
      participantMatchesTarget(
        { email: "i.made.ariana@its.ac.id", displayName: "I Made Ariana" },
        target("Prof. I Made Ariana"),
      ),
    ).toBe(true);
    expect(
      participantMatchesTarget(
        { email: "someone@example.com", displayName: "Prof. Dr. Ketut Buda Artana" },
        target("Prof. Ketut Buda Artana"),
      ),
    ).toBe(true);
  });

  it("matches the configured production email exactly", () => {
    const putu = target("Putu Widhi, ST.");
    expect(putu.email).toBe("rahwidhi@gmail.com");
    expect(
      participantMatchesTarget(
        { email: "rahwidhi@gmail.com" },
        { ...putu, aliases: [] },
      ),
    ).toBe(true);
    expect(
      participantMatchesTarget(
        { email: "putu.widhi@its.ac.id" },
        { ...putu, aliases: ["putu widhi"] },
      ),
    ).toBe(true);
  });

  it("falls back to a real or deterministic email when none is configured", () => {
    expect(
      fallbackEmailForTarget(target("Danuja Wijayanto, MSc.")),
    ).toBe("danujawijayanto@rams.local");
    expect(fallbackEmailForTarget(target("Putu Widhi, ST."))).toBe(
      "rahwidhi@gmail.com",
    );
    expect(fallbackEmailForTarget(target("Prof. Ketut Buda Artana"))).toBe(
      "ketutbuda@gmail.com",
    );
    expect(fallbackEmailForTarget(target("Fadilla Indrayuni P., PhD."))).toBe(
      "fadilla@its.ac.id",
    );
    expect(fallbackEmailForTarget(target("AAB Dinariyana Dwi P., PhD."))).toBe(
      "dinariyana@yahoo.com",
    );
  });

  it("keeps Putu Widhi as an active DOSEN account", () => {
    const putu = target("Putu Widhi, ST.");
    expect(putu.ensureRole).toBe("DOSEN");
    expect(putu.ensureActive).toBe(true);
  });
});
