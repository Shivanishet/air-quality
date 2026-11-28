import assert from "node:assert/strict";
import test from "node:test";
import {
  LEGACY_PREFERENCE_KEYS as KEYS,
  migrateLegacyPreferences,
  readLegacyPreferenceValues,
} from "../src/services/legacyPreferencesMigration.js";

class MemoryStorage {
  constructor(values) {
    this.values = new Map(Object.entries(values));
  }

  getItem(key) {
    return this.values.has(key) ? this.values.get(key) : null;
  }

  removeItem(key) {
    this.values.delete(key);
  }
}

const profile = {
  age_group: "above_60",
  respiratory_sensitivity: "asthma",
  activity_level: "low",
  exposure_hours: 3.5,
};
const activity = { activity: "cycling", duration: 2 };
const legacyHistory = [
  {
    id: "1700000000000-abc123",
    timestamp: "2023-11-14T22:13:20.000Z",
    title: "Pollution alert",
    details: ["PM2.5 reading is elevated"],
  },
];

function storageWithAllValues() {
  return new MemoryStorage({
    [KEYS.healthProfile]: JSON.stringify(profile),
    [KEYS.activityPreferences]: JSON.stringify(activity),
    [KEYS.alertHistory]: JSON.stringify(legacyHistory),
    [KEYS.historySignature]:
      "aqi-unhealthy for sensitive groups|pollutant-pm2_5",
    [KEYS.notificationSignature]: "pollutant-pm2_5",
  });
}

function matchingMongoState() {
  return {
    health_profile: profile,
    activity_preferences: activity,
    alert_history: [
      {
        id: "65abc1234567890123456789",
        timestamp: "2023-11-14T22:13:20+00:00",
        title: "Pollution alert",
        details: ["PM2.5 reading is elevated"],
      },
    ],
    history_signature:
      "aqi-unhealthy-for-sensitive-groups|pollutant-pm2_5",
    notification_signature: "pollutant-pm2_5",
  };
}

function runMigration(storage, overrides = {}) {
  return migrateLegacyPreferences({
    accountId: "account-a",
    getCurrentAccountId: () => "account-a",
    storage,
    postMigration: async () => ({ data: { results: {} } }),
    getState: async () => ({ data: matchingMongoState() }),
    ...overrides,
  });
}

test("removes legacy keys only after independent Mongo read-back matches", async () => {
  const storage = storageWithAllValues();
  const originalValues = readLegacyPreferenceValues(storage);
  let postObservedOriginalValues = false;
  let migrationPayload;

  const result = await runMigration(storage, {
    postMigration: async (payload) => {
      migrationPayload = payload;
      postObservedOriginalValues =
        JSON.stringify(readLegacyPreferenceValues(storage)) ===
        JSON.stringify(originalValues);
      return { data: { results: {} } };
    },
  });

  assert.equal(postObservedOriginalValues, true);
  assert.equal(migrationPayload.alert_history[0].id, legacyHistory[0].id);
  assert.equal(result.verifiedKeys.length, 5);
  assert.deepEqual(result.remainingKeys, []);
});

test("preserves every legacy value when the migration request fails", async () => {
  const storage = storageWithAllValues();
  const originalValues = readLegacyPreferenceValues(storage);

  await assert.rejects(
    runMigration(storage, {
      postMigration: async () => {
        throw new Error("temporary API failure");
      },
    }),
    /temporary API failure/
  );
  assert.deepEqual(readLegacyPreferenceValues(storage), originalValues);
});

test("keeps values after unverified success and completes safely on retry", async () => {
  const storage = storageWithAllValues();
  const originalValues = readLegacyPreferenceValues(storage);
  let postCount = 0;
  let verificationAvailable = false;
  const overrides = {
    postMigration: async () => {
      postCount += 1;
      return {
        data: {
          results: Object.fromEntries(
            Object.keys(originalValues).map((key) => [key, "already_present"])
          ),
        },
      };
    },
    getState: async () => ({
      data: verificationAvailable
        ? matchingMongoState()
        : { alert_history: [], history_signature: "", notification_signature: "" },
    }),
  };

  const firstAttempt = await runMigration(storage, overrides);
  assert.deepEqual(firstAttempt.remainingKeys, Object.keys(originalValues));
  assert.deepEqual(readLegacyPreferenceValues(storage), originalValues);

  verificationAvailable = true;
  const retry = await runMigration(storage, overrides);
  assert.equal(postCount, 2);
  assert.equal(retry.verifiedKeys.length, 5);
  assert.deepEqual(retry.remainingKeys, []);
});

test("does not remove local data when the signed-in account changes", async () => {
  const storage = storageWithAllValues();
  const originalValues = readLegacyPreferenceValues(storage);
  let accountId = "account-a";

  await assert.rejects(
    runMigration(storage, {
      getCurrentAccountId: () => accountId,
      postMigration: async () => {
        accountId = "account-b";
        return { data: { results: {} } };
      },
    }),
    /account changed/
  );
  assert.deepEqual(readLegacyPreferenceValues(storage), originalValues);
});

test("leaves invalid legacy values untouched without sending them", async () => {
  const invalidRawValue = "{\"age_group\":\"invalid\"}";
  const storage = new MemoryStorage({
    [KEYS.healthProfile]: invalidRawValue,
  });
  let requestSent = false;

  const result = await runMigration(storage, {
    postMigration: async () => {
      requestSent = true;
      return { data: { results: {} } };
    },
  });

  assert.equal(requestSent, false);
  assert.deepEqual(result.invalidKeys, [KEYS.healthProfile]);
  assert.equal(storage.getItem(KEYS.healthProfile), invalidRawValue);
});

test("removes only verified sections when another section conflicts", async () => {
  const storage = new MemoryStorage({
    [KEYS.healthProfile]: JSON.stringify(profile),
    [KEYS.activityPreferences]: JSON.stringify(activity),
  });

  const result = await runMigration(storage, {
    getState: async () => ({
      data: {
        health_profile: profile,
        activity_preferences: { activity: "walking", duration: 1 },
      },
    }),
  });

  assert.deepEqual(result.verifiedKeys, [KEYS.healthProfile]);
  assert.deepEqual(result.remainingKeys, [KEYS.activityPreferences]);
  assert.equal(storage.getItem(KEYS.activityPreferences), JSON.stringify(activity));
});
