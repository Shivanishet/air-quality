export const LEGACY_PREFERENCE_KEYS = Object.freeze({
  healthProfile: "aiguardHealthProfile",
  activityPreferences: "aiguard_activity_preferences",
  alertHistory: "aiguardPollutionAlertHistory",
  historySignature: "aiguardLastPollutionAlert",
  notificationSignature: "aiguardLastNotifiedSignature",
});

const HEALTH_PROFILE_VALUES = {
  age_group: ["under_18", "18_60", "above_60"],
  respiratory_sensitivity: ["unknown", "none", "asthma", "allergies"],
  activity_level: ["low", "moderate", "high"],
};
const VALID_ACTIVITIES = ["walking", "running", "cycling", "outdoor_work"];
const VALID_DURATIONS = [1, 2, 3];

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseJSON(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function normalizeProfile(value) {
  if (!isRecord(value)) return null;
  const required = [...Object.keys(HEALTH_PROFILE_VALUES), "exposure_hours"];
  if (
    Object.keys(value).length !== required.length ||
    required.some((key) => !Object.hasOwn(value, key))
  ) {
    return null;
  }
  for (const [key, choices] of Object.entries(HEALTH_PROFILE_VALUES)) {
    if (!choices.includes(value[key])) return null;
  }
  const exposureHours = value.exposure_hours;
  if (
    typeof exposureHours !== "number" ||
    !Number.isFinite(exposureHours) ||
    exposureHours < 0 ||
    exposureHours > 24
  ) {
    return null;
  }
  return {
    age_group: value.age_group,
    respiratory_sensitivity: value.respiratory_sensitivity,
    activity_level: value.activity_level,
    exposure_hours: exposureHours,
  };
}

function normalizeActivity(value) {
  if (!isRecord(value) || Object.keys(value).length !== 2) return null;
  const duration = value.duration;
  if (
    typeof duration !== "number" ||
    !VALID_ACTIVITIES.includes(value.activity) ||
    !VALID_DURATIONS.includes(duration)
  ) {
    return null;
  }
  return { activity: value.activity, duration };
}

function normalizeHistory(value) {
  if (!Array.isArray(value) || value.length > 10) return null;
  const entries = [];
  const seenIds = new Set();
  for (const entry of value) {
    if (
      !isRecord(entry) ||
      Object.keys(entry).length !== 4 ||
      !["id", "timestamp", "title", "details"].every((key) =>
        Object.hasOwn(entry, key)
      ) ||
      typeof entry.id !== "string" ||
      !entry.id ||
      entry.id.length > 100 ||
      seenIds.has(entry.id) ||
      typeof entry.timestamp !== "string" ||
      typeof entry.title !== "string" ||
      !entry.title.trim() ||
      entry.title.length > 160 ||
      !Array.isArray(entry.details) ||
      entry.details.length < 1 ||
      entry.details.length > 16 ||
      entry.details.some(
        (detail) =>
          typeof detail !== "string" ||
          !detail.trim() ||
          detail.length > 160
      )
    ) {
      return null;
    }
    if (!/(Z|[+-]\d{2}:\d{2})$/i.test(entry.timestamp)) return null;
    const timestamp = new Date(entry.timestamp);
    if (!Number.isFinite(timestamp.getTime())) return null;
    seenIds.add(entry.id);
    entries.push({
      id: entry.id,
      timestamp: timestamp.toISOString(),
      title: entry.title.trim(),
      details: entry.details.map((detail) => detail.trim()),
    });
  }
  return entries;
}

function normalizeSignature(value) {
  if (typeof value !== "string" || value.length > 1600) return null;
  if (value === "") return "";
  const ids = value.split("|").map((id) =>
    id.trim().toLowerCase().replace(/\s+/g, "-")
  );
  if (
    ids.length > 16 ||
    ids.some((id) => !/^[a-z0-9_-]{1,80}$/.test(id)) ||
    new Set(ids).size !== ids.length
  ) {
    return null;
  }
  return ids.sort().join("|");
}

export function readLegacyPreferenceValues(storage) {
  const values = {};
  for (const key of Object.values(LEGACY_PREFERENCE_KEYS)) {
    const value = storage.getItem(key);
    if (value !== null) values[key] = value;
  }
  return values;
}

function prepareMigration(values, accountId) {
  const payload = { expected_account_id: accountId };
  const candidates = {};
  const invalidKeys = [];
  const definitions = [
    ["healthProfile", "health_profile", normalizeProfile, parseJSON],
    [
      "activityPreferences",
      "activity_preferences",
      normalizeActivity,
      parseJSON,
    ],
    ["alertHistory", "alert_history", normalizeHistory, parseJSON],
    ["historySignature", "history_signature", normalizeSignature, (value) => value],
    [
      "notificationSignature",
      "notification_signature",
      normalizeSignature,
      (value) => value,
    ],
  ];

  for (const [name, field, normalize, parse] of definitions) {
    const key = LEGACY_PREFERENCE_KEYS[name];
    if (!Object.hasOwn(values, key)) continue;
    const candidate = normalize(parse(values[key]));
    if (candidate === null) {
      invalidKeys.push(key);
      continue;
    }
    payload[field] = candidate;
    candidates[key] = { field, value: candidate, raw: values[key] };
  }
  return { payload, candidates, invalidKeys };
}

function sameHistory(expected, stored) {
  if (!Array.isArray(stored) || stored.length !== expected.length) return false;
  return expected.every((entry, index) => {
    const current = stored[index];
    const timestamp = new Date(current.timestamp);
    return (
      Number.isFinite(timestamp.getTime()) &&
      timestamp.toISOString() === entry.timestamp &&
      current.title === entry.title &&
      JSON.stringify(current.details) === JSON.stringify(entry.details)
    );
  });
}

function stableStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  if (isRecord(value)) {
    const entries = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

function matchesVerifiedValue(field, expected, state) {
  if (field === "alert_history") {
    return sameHistory(expected, state.alert_history);
  }
  return stableStringify(state[field]) === stableStringify(expected);
}

export async function migrateLegacyPreferences({
  accountId,
  getCurrentAccountId,
  storage,
  postMigration,
  getState,
}) {
  const originalValues = readLegacyPreferenceValues(storage);
  const { payload, candidates, invalidKeys } = prepareMigration(
    originalValues,
    accountId
  );
  const candidateKeys = Object.keys(candidates);
  const assertCurrentAccount = () => {
    if (getCurrentAccountId() !== accountId) {
      throw new Error("The signed-in account changed. Saved browser data was kept.");
    }
  };

  if (candidateKeys.length > 0) {
    assertCurrentAccount();
    if (typeof postMigration !== "function" || typeof getState !== "function") {
      throw new Error("The migration service is unavailable.");
    }
    await postMigration(payload);
    assertCurrentAccount();

    const { data: state } = await getState(accountId);
    assertCurrentAccount();

    for (const key of candidateKeys) {
      const candidate = candidates[key];
      if (
        matchesVerifiedValue(candidate.field, candidate.value, state) &&
        storage.getItem(key) === candidate.raw
      ) {
        assertCurrentAccount();
        storage.removeItem(key);
      }
    }
  }

  const remainingKeys = Object.keys(readLegacyPreferenceValues(storage));
  return {
    invalidKeys,
    remainingKeys,
    verifiedKeys: candidateKeys.filter(
      (key) => !remainingKeys.includes(key)
    ),
  };
}
