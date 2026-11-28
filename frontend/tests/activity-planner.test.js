import assert from "node:assert/strict";
import test from "node:test";
import {
  findRecommendedActivitySlots,
  getActivityAQIThreshold,
} from "../src/utils/activityPlanner.js";

const now = new Date("2026-11-28T00:00:00.000Z");
const profile = {
  age_group: "18_60",
  respiratory_sensitivity: "none",
  activity_level: "moderate",
};

function forecast(values) {
  return values.map((aqi, index) => ({
    forecast_time: new Date(
      now.getTime() + (index + 1) * 60 * 60 * 1000
    ).toISOString(),
    predicted_us_aqi: aqi,
  }));
}

test("activity intensity changes the conservative AQI threshold", () => {
  assert.ok(
    getActivityAQIThreshold("walking", profile, 1) >
      getActivityAQIThreshold("running", profile, 1)
  );
  assert.equal(
    getActivityAQIThreshold("cycling", profile, 1),
    getActivityAQIThreshold("running", profile, 1)
  );
});

test("age, sensitivity, activity level, and duration lower the threshold", () => {
  const asthmaProfile = {
    ...profile,
    age_group: "above_60",
    respiratory_sensitivity: "asthma",
    activity_level: "high",
  };
  assert.ok(
    getActivityAQIThreshold("walking", profile, 1) >
      getActivityAQIThreshold("walking", asthmaProfile, 1)
  );
  assert.ok(
    getActivityAQIThreshold("walking", profile, 1) >
      getActivityAQIThreshold("walking", profile, 3)
  );
});

test("forecast changes produce only slots meeting the activity threshold", () => {
  const walking = findRecommendedActivitySlots(forecast([95, 95, 70]), {
    activity: "walking",
    duration: 1,
    healthProfile: profile,
    now,
  });
  const running = findRecommendedActivitySlots(forecast([95, 95, 70]), {
    activity: "running",
    duration: 1,
    healthProfile: profile,
    now,
  });

  assert.equal(walking.slots.length, 3);
  assert.equal(running.slots.length, 1);
  assert.equal(running.slots[0].maximumAQI, 70);
});

test("every consecutive hour in the requested duration must meet the threshold", () => {
  const result = findRecommendedActivitySlots(forecast([40, 110, 40]), {
    activity: "walking",
    duration: 2,
    healthProfile: profile,
    now,
  });

  assert.equal(result.slots.length, 0);
});

test("sensitive profiles affect which forecast windows qualify", () => {
  const values = forecast([85, 85]);
  const healthy = findRecommendedActivitySlots(values, {
    activity: "walking",
    duration: 1,
    healthProfile: profile,
    now,
  });
  const sensitive = findRecommendedActivitySlots(values, {
    activity: "walking",
    duration: 1,
    healthProfile: { ...profile, respiratory_sensitivity: "asthma" },
    now,
  });

  assert.equal(healthy.slots.length, 2);
  assert.equal(sensitive.slots.length, 0);
});

test("no suitable forecast returns an empty list consistently", () => {
  const input = {
    activity: "running",
    duration: 1,
    healthProfile: profile,
    now,
  };
  const first = findRecommendedActivitySlots(forecast([200, 220]), input);
  const second = findRecommendedActivitySlots(forecast([200, 220]), input);

  assert.deepEqual(first, second);
  assert.deepEqual(first.slots, []);
});
