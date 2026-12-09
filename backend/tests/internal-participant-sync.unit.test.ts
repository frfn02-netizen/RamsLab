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
  });

  it("falls back to a deterministic local email when none is configured", () => {
    expect(
      fallbackEmailForTarget(target("Danuja Wijayanto, MSc.")),
    ).toBe("danujawijayanto@rams.local");
    expect(fallbackEmailForTarget(target("Putu Widhi, ST."))).toBe(
      "rahwidhi@gmail.com",
    );
  });

  it("keeps Putu Widhi as an active DOSEN account", () => {
    const putu = target("Putu Widhi, ST.");
    expect(putu.ensureRole).toBe("DOSEN");
    expect(putu.ensureActive).toBe(true);
  });
});
