import type { Collection, IndexDescription } from "mongodb";
import { describe, expect, it } from "vitest";

import {
  createMeetingReminderIndexes,
  LEGACY_MEETING_REMINDER_INDEX_NAMES,
  MEETING_REMINDER_INDEX_SPECS,
} from "../src/modules/meeting-reminders/meeting-reminder.index.js";
import type { MeetingReminderDelivery } from "../src/modules/meeting-reminders/meeting-reminder.types.js";

function createFakeCollection(initial: IndexDescription[]) {
  let indexes = initial.map((index) => ({
    ...index,
    key: { ...index.key },
  }));
  const operations: string[] = [];

  const collection = {
    async indexes() {
      return indexes.map((index) => ({ ...index, key: { ...index.key } }));
    },
    async createIndex(
      key: Record<string, number>,
      options: { name: string; unique?: boolean },
    ) {
      indexes.push({ key, ...options });
      operations.push(`create:${options.name}`);
      return options.name;
    },
    async dropIndex(name: string) {
      indexes = indexes.filter((index) => index.name !== name);
      operations.push(`drop:${name}`);
    },
  } as unknown as Collection<MeetingReminderDelivery>;

  return {
    collection,
    operations,
    getIndexes: () => indexes,
  };
}

function specIndex(spec: (typeof MEETING_REMINDER_INDEX_SPECS)[number]) {
  return {
    key: spec.key,
    name: spec.name,
    ...("unique" in spec ? { unique: spec.unique } : {}),
  };
}

describe("meeting reminder indexes", () => {
  it("creates the email delivery indexes", async () => {
    const fake = createFakeCollection([{ key: { _id: 1 }, name: "_id_" }]);

    await createMeetingReminderIndexes(fake.collection);

    expect(fake.operations).toEqual(
      MEETING_REMINDER_INDEX_SPECS.map((spec) => `create:${spec.name}`),
    );
    expect(fake.getIndexes().map((index) => index.name)).toEqual([
      "_id_",
      ...MEETING_REMINDER_INDEX_SPECS.map((spec) => spec.name),
    ]);
    expect(
      fake
        .getIndexes()
        .find((index) => index.name === "meeting_reminder_delivery_unique_v2")
        ?.unique,
    ).toBe(true);
  });

  it("drops obsolete index names after creating the active ones", async () => {
    const fake = createFakeCollection([
      { key: { _id: 1 }, name: "_id_" },
      ...LEGACY_MEETING_REMINDER_INDEX_NAMES.map((name) => ({
        key: { meetingId: 1 },
        name,
      })),
    ]);

    await createMeetingReminderIndexes(fake.collection);

    for (const legacyName of LEGACY_MEETING_REMINDER_INDEX_NAMES) {
      expect(fake.operations).toContain(`drop:${legacyName}`);
      expect(fake.getIndexes().some((index) => index.name === legacyName)).toBe(
        false,
      );
    }

    const uniqueCreate = fake.operations.indexOf(
      "create:meeting_reminder_delivery_unique_v2",
    );
    const lastLegacyDrop = Math.max(
      ...LEGACY_MEETING_REMINDER_INDEX_NAMES.map((name) =>
        fake.operations.indexOf(`drop:${name}`),
      ),
    );
    expect(uniqueCreate).toBeGreaterThanOrEqual(0);
    expect(lastLegacyDrop).toBeGreaterThan(uniqueCreate);
  });

  it("is idempotent when the active indexes already exist", async () => {
    const fake = createFakeCollection([
      { key: { _id: 1 }, name: "_id_" },
      ...MEETING_REMINDER_INDEX_SPECS.map(specIndex),
    ]);

    await createMeetingReminderIndexes(fake.collection);
    await createMeetingReminderIndexes(fake.collection);

    expect(fake.operations).toEqual([]);
  });

  it("replaces an incompatible active index definition", async () => {
    const spec = MEETING_REMINDER_INDEX_SPECS[0];
    const fake = createFakeCollection([
      { key: { _id: 1 }, name: "_id_" },
      { key: { meetingId: 1 }, name: spec.name, unique: true },
    ]);

    await createMeetingReminderIndexes(fake.collection);

    expect(fake.operations).toContain(`drop:${spec.name}`);
    expect(fake.operations).toContain(`create:${spec.name}`);
  });
});
