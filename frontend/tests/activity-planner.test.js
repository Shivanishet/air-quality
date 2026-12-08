import assert from "node:assert/strict";
import test from "node:test";
import {
  buildWeeklyScheduleRecommendations,
  findRecommendedActivitySlots,
  getCurrentWeekDateEntries,
  getForecastDateKey,
} from "../src/utils/activityPlanner.js";

const defaultOptions = {
  durationMinutes: 60,
  threshold: 100,
  now: new Date("2026-11-28T06:00:00.000Z"),
  day: "saturday",
  startHour: 7,
  endHour: 13,
  timeZone: "UTC",
};

function forecastFrom(hour, readings, date = "2026-11-28") {
  return readings.map((aqi, index) => ({
    forecast_time: `${date}T${String(hour + index).padStart(2, "0")}:00:00`,
    predicted_us_aqi: aqi,
  }));
}

function hourlyForecastFromUtc(start, count) {
  const startTime = new Date(start).getTime();
  return Array.from({ length: count }, (_, index) => ({
    forecast_time: new Date(startTime + index * 60 * 60 * 1000).toISOString(),
    predicted_us_aqi: 50,
  }));
}

test("requires a server-provided activity planning boundary", () => {
  assert.throws(
    () => findRecommendedActivitySlots(forecastFrom(7, [40]), {
      ...defaultOptions,
      threshold: undefined,
    }),
    /server-provided activity planning boundary/
  );
});

test("uses the activity-specific threshold for complete forecast windows", () => {
  const values = forecastFrom(7, [95, 70]);
  const walking = findRecommendedActivitySlots(values, {
    ...defaultOptions,
    durationMinutes: 120,
    threshold: 100,
    endHour: 9,
  });
  const running = findRecommendedActivitySlots(values, {
    ...defaultOptions,
    durationMinutes: 120,
    threshold: 80,
    endHour: 9,
  });

  assert.equal(walking.slots.length, 1);
  assert.equal(running.slots.length, 0);
  assert.equal(running.reason, "threshold");
});

test("checks AQI across every forecast hour overlapping the activity duration", () => {
  const result = findRecommendedActivitySlots(forecastFrom(7, [40, 110]), {
    ...defaultOptions,
    durationMinutes: 90,
    endHour: 9,
  });

  assert.deepEqual(result.slots, []);
  assert.equal(result.reason, "threshold");
});

test("combines adjacent suitable starts into one recommendation per continuous window", () => {
  const result = findRecommendedActivitySlots(
    forecastFrom(7, [60, 45, 130, 50, 40]),
    { ...defaultOptions, durationMinutes: 60, endHour: 12 }
  );

  assert.equal(result.slots.length, 2);
  assert.deepEqual(
    result.slots.map((slot) => slot.start),
    ["2026-11-28T11:00:00.000Z", "2026-11-28T08:00:00.000Z"]
  );
});

test("supports short, long, and custom minute durations without unit ambiguity", () => {
  const readings = forecastFrom(7, [40, 42, 44, 46, 48, 50]);

  for (const durationMinutes of [15, 30, 60, 90, 120, 75]) {
    const result = findRecommendedActivitySlots(readings, {
      ...defaultOptions,
      durationMinutes,
      endHour: 13,
    });

    assert.ok(result.slots.length > 0, `${durationMinutes} minutes should fit`);
    const [slot] = result.slots;
    assert.equal(slot.durationMinutes, durationMinutes);
    assert.equal(
      new Date(slot.end).getTime() - new Date(slot.start).getTime(),
      durationMinutes * 60 * 1000
    );
  }
});

test("reports missing coverage instead of treating a missing hour as clean air", () => {
  const missingHour = [
    { forecast_time: "2026-11-28T07:00:00", predicted_us_aqi: 40 },
    { forecast_time: "2026-11-28T09:00:00", predicted_us_aqi: 40 },
  ];
  const missingValue = forecastFrom(7, [40, null]);

  for (const readings of [missingHour, missingValue]) {
    const result = findRecommendedActivitySlots(readings, {
      ...defaultOptions,
      durationMinutes: 90,
    });
    assert.equal(result.slots.length, 0);
    assert.equal(result.reason, "no_forecast");
  }
});

test("never returns a slot that starts before now and can use a current window's remaining time", () => {
  const result = findRecommendedActivitySlots(forecastFrom(7, [45, 45, 45]), {
    ...defaultOptions,
    now: new Date("2026-11-28T07:30:00.000Z"),
    durationMinutes: 30,
    endHour: 10,
  });

  assert.equal(result.slots.length, 1);
  assert.equal(result.slots[0].start, "2026-11-28T07:30:00.000Z");
  assert.ok(new Date(result.slots[0].start) >= new Date("2026-11-28T07:30:00.000Z"));
});

test("reports insufficient remaining time for an in-progress window", () => {
  const result = findRecommendedActivitySlots(forecastFrom(7, [45]), {
    ...defaultOptions,
    now: new Date("2026-11-28T07:30:00.000Z"),
    durationMinutes: 60,
    endHour: 8,
  });

  assert.deepEqual(result.slots, []);
  assert.equal(result.reason, "insufficient_time");
});

test("reports a selected weekday time range that has already passed", () => {
  const result = findRecommendedActivitySlots(forecastFrom(7, [45]), {
    ...defaultOptions,
    now: new Date("2026-11-28T09:00:00.000Z"),
    startHour: 7,
    endHour: 8,
  });

  assert.deepEqual(result.slots, []);
  assert.equal(result.reason, "past");
});

test("reports when the requested duration exceeds its selected time range", () => {
  const result = findRecommendedActivitySlots(forecastFrom(7, [45]), {
    ...defaultOptions,
    durationMinutes: 90,
    startHour: 7,
    endHour: 8,
  });

  assert.deepEqual(result.slots, []);
  assert.equal(result.reason, "insufficient_time");
});

test("uses the forecast location timezone for day and time boundaries", () => {
  const result = findRecommendedActivitySlots(
    [
      { forecast_time: "2026-11-30T06:00:00", predicted_us_aqi: 42 },
      { forecast_time: "2026-11-30T07:00:00", predicted_us_aqi: 45 },
    ],
    {
      durationMinutes: 60,
      threshold: 100,
      now: new Date("2026-11-29T00:00:00.000Z"),
      day: "monday",
      startHour: 6,
      endHour: 8,
      timeZone: "Asia/Kolkata",
    }
  );

  assert.equal(result.slots.length, 1);
  assert.equal(result.slots[0].start, "2026-11-30T00:30:00.000Z");
  assert.equal(result.slots[0].timeZone, "Asia/Kolkata");
});

test("reports no forecast coverage when no matching forecast window exists", () => {
  const result = findRecommendedActivitySlots([], defaultOptions);

  assert.deepEqual(result.slots, []);
  assert.equal(result.reason, "no_forecast");
});

test("today-only recommendations never select past windows at common local times", () => {
  const date = "2026-11-28";
  const forecast = hourlyForecastFromUtc(`${date}T00:00:00Z`, 48);

  for (const hour of [6, 10, 13, 16, 20]) {
    const now = new Date(`${date}T${String(hour).padStart(2, "0")}:00:00Z`);
    const result = findRecommendedActivitySlots(forecast, {
      durationMinutes: 60,
      threshold: 100,
      now,
      restrictToToday: true,
      timeZone: "UTC",
    });

    assert.ok(result.slots.length > 0, `${hour}:00 should have a suitable window`);
    const [slot] = result.slots;
    assert.ok(new Date(slot.start) >= now, `${hour}:00 returned a past start`);
    assert.equal(new Date(slot.start).toISOString().slice(0, 10), date);
    assert.equal(
      new Date(new Date(slot.end).getTime() - 1).toISOString().slice(0, 10),
      date
    );
  }
});

test("today-only recommendations exclude tomorrow and reject durations crossing midnight", () => {
  const forecast = hourlyForecastFromUtc("2026-11-28T20:00:00Z", 8);
  const result = findRecommendedActivitySlots(forecast, {
    durationMinutes: 60,
    threshold: 100,
    now: new Date("2026-11-28T23:30:00Z"),
    restrictToToday: true,
    timeZone: "UTC",
  });

  assert.deepEqual(result.slots, []);
  assert.equal(result.reason, "insufficient_time");
});

test("today-only recommendations follow the forecast timezone across midnight", () => {
  const forecast = hourlyForecastFromUtc("2026-11-29T07:00:00Z", 5);
  const beforeMidnight = findRecommendedActivitySlots(forecast, {
    durationMinutes: 60,
    threshold: 100,
    now: new Date("2026-11-29T07:30:00Z"),
    restrictToToday: true,
    timeZone: "America/Los_Angeles",
  });
  const afterMidnight = findRecommendedActivitySlots(forecast, {
    durationMinutes: 30,
    threshold: 100,
    now: new Date("2026-11-29T08:15:00Z"),
    restrictToToday: true,
    timeZone: "America/Los_Angeles",
  });

  assert.deepEqual(beforeMidnight.slots, []);
  assert.equal(afterMidnight.slots.length, 1);
  assert.equal(afterMidnight.slots[0].start, "2026-11-29T08:15:00.000Z");
  assert.equal(
    new Intl.DateTimeFormat("en-US", {
      timeZone: afterMidnight.slots[0].timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(afterMidnight.slots[0].start)),
    "11/29/2026"
  );
});

test("builds a Monday-to-Sunday calendar in the selected timezone", () => {
  const week = getCurrentWeekDateEntries(
    new Date("2026-11-29T17:45:00.000Z"),
    "Asia/Kolkata"
  );

  assert.deepEqual(
    week.map(({ day, dateKey, period }) => ({ day, dateKey, period })),
    [
      { day: "monday", dateKey: "2026-11-23", period: "past" },
      { day: "tuesday", dateKey: "2026-11-24", period: "past" },
      { day: "wednesday", dateKey: "2026-11-25", period: "past" },
      { day: "thursday", dateKey: "2026-11-26", period: "past" },
      { day: "friday", dateKey: "2026-11-27", period: "past" },
      { day: "saturday", dateKey: "2026-11-28", period: "past" },
      { day: "sunday", dateKey: "2026-11-29", period: "today" },
    ]
  );
});

test("groups every scheduled weekday and uses only that date's forecast", () => {
  const now = new Date("2026-11-30T06:00:00.000Z");
  const schedule = [
    { day: "monday", activity: "walking", start_hour: 7, end_hour: 10, duration_minutes: 60 },
    { day: "tuesday", activity: "cycling", start_hour: 7, end_hour: 10, duration_minutes: 60 },
    { day: "wednesday", activity: "running", start_hour: 7, end_hour: 10, duration_minutes: 60 },
  ];
  const forecast = [
    ...forecastFrom(7, [40, 40, 120], "2026-11-30"),
    ...forecastFrom(7, [115, 70, 70], "2026-12-01"),
  ];
  const groups = buildWeeklyScheduleRecommendations(
    schedule,
    forecast,
    {
      "walking:60": { recommended_aqi_threshold: 100 },
      "cycling:60": { recommended_aqi_threshold: 100 },
      "running:60": { recommended_aqi_threshold: 100 },
    },
    { now, timeZone: "UTC" }
  );

  assert.equal(groups.length, 7);
  assert.equal(groups[0].activities[0].slots[0].start, "2026-11-30T08:00:00.000Z");
  assert.equal(groups[0].activities[0].slots[0].maximumAQI, 40);
  assert.equal(groups[1].activities[0].slots[0].start, "2026-12-01T08:00:00.000Z");
  assert.equal(groups[1].activities[0].slots[0].maximumAQI, 70);
  assert.equal(groups[2].activities[0].status, "forecast_unavailable");
  assert.equal(groups[3].status, "no_activity");
  assert.equal(groups[3].dateKey, "2026-12-03");
});

test("searches the full scheduled date instead of only the preferred hours", () => {
  const groups = buildWeeklyScheduleRecommendations(
    [{
      day: "monday",
      activity: "walking",
      start_hour: 7,
      end_hour: 8,
      duration_minutes: 60,
    }],
    forecastFrom(7, [120, 70, 60], "2026-11-30"),
    { "walking:60": { recommended_aqi_threshold: 100 } },
    { now: new Date("2026-11-30T06:00:00.000Z"), timeZone: "UTC" }
  );

  assert.equal(groups[0].activities[0].status, "recommended");
  assert.equal(
    groups[0].activities[0].slots[0].start,
    "2026-11-30T09:00:00.000Z"
  );
  assert.equal(
    groups[0].activities[0].slots[0].scheduledDate,
    "2026-11-30"
  );
});

test("searches later windows after the original preferred time has passed", () => {
  const groups = buildWeeklyScheduleRecommendations(
    [{
      day: "monday",
      activity: "walking",
      start_hour: 7,
      end_hour: 8,
      duration_minutes: 60,
    }],
    forecastFrom(7, [40, 45, 50], "2026-11-30"),
    { "walking:60": { recommended_aqi_threshold: 100 } },
    { now: new Date("2026-11-30T07:30:00.000Z"), timeZone: "UTC" }
  );

  assert.equal(groups[0].activities[0].status, "recommended");
  assert.equal(
    groups[0].activities[0].slots[0].start,
    "2026-11-30T08:00:00.000Z"
  );
});

test("evaluates every scheduled weekday and multiple activities on the same date", () => {
  const start = new Date("2026-11-30T00:00:00.000Z");
  const forecast = Array.from({ length: 7 * 24 }, (_, index) => ({
    forecast_time: new Date(start.getTime() + index * 60 * 60 * 1000).toISOString(),
    predicted_us_aqi: 45,
  }));
  const schedule = [
    ...["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
      .map((day) => ({
        day,
        activity: "walking",
        start_hour: 7,
        end_hour: 8,
        duration_minutes: 30,
      })),
    {
      day: "monday",
      activity: "cycling",
      start_hour: 9,
      end_hour: 10,
      duration_minutes: 60,
    },
  ];
  const groups = buildWeeklyScheduleRecommendations(
    schedule,
    forecast,
    {
      "walking:30": { recommended_aqi_threshold: 100 },
      "cycling:60": { recommended_aqi_threshold: 100 },
    },
    { now: new Date("2026-11-30T06:00:00.000Z"), timeZone: "UTC" }
  );

  assert.deepEqual(
    groups.map((group) => group.activities.map((activity) => activity.status)),
    [
      ["recommended", "recommended"],
      ["recommended"],
      ["recommended"],
      ["recommended"],
      ["recommended"],
      ["recommended"],
      ["recommended"],
    ]
  );
});

test("recommendations respect saved activity times and avoid overlapping them", () => {
  const schedule = [
    {
      day: "monday",
      activity: "walking",
      start_hour: 7,
      end_hour: 9,
      duration_minutes: 30,
    },
    {
      day: "monday",
      activity: "cycling",
      start_hour: 9,
      end_hour: 11,
      duration_minutes: 60,
    },
  ];
  const forecast = forecastFrom(7, [45, 45, 45, 45, 45], "2026-11-30");
  const groups = buildWeeklyScheduleRecommendations(
    schedule,
    forecast,
    {
      "walking:30": { recommended_aqi_threshold: 100 },
      "cycling:60": { recommended_aqi_threshold: 100 },
    },
    { now: new Date("2026-11-30T06:00:00.000Z"), timeZone: "UTC" }
  );

  for (const activity of groups[0].activities) {
    assert.ok(activity.slots.length > 0);
    for (const slot of activity.slots) {
      const start = new Date(slot.start).getTime();
      const end = new Date(slot.end).getTime();
      assert.ok(!(start < Date.parse("2026-11-30T07:30:00.000Z") &&
        end > Date.parse("2026-11-30T07:00:00.000Z")));
      assert.ok(!(start < Date.parse("2026-11-30T10:00:00.000Z") &&
        end > Date.parse("2026-11-30T09:00:00.000Z")));
    }
  }
});

test("date-specific saved recommendations appear only on their saved date", () => {
  const groups = buildWeeklyScheduleRecommendations(
    [
      {
        day: "monday",
        activity: "walking",
        start_hour: 7,
        end_hour: 8,
        duration_minutes: 30,
        scheduled_date: "2026-11-30",
        start_time: "2026-11-30T07:30:00.000Z",
        end_time: "2026-11-30T08:00:00.000Z",
        time_zone: "UTC",
      },
      {
        day: "monday",
        activity: "cycling",
        start_hour: 7,
        end_hour: 8,
        duration_minutes: 30,
        scheduled_date: "2026-12-07",
        start_time: "2026-12-07T07:30:00.000Z",
        end_time: "2026-12-07T08:00:00.000Z",
        time_zone: "UTC",
      },
    ],
    forecastFrom(7, [45, 50], "2026-11-30"),
    { "walking:30": { recommended_aqi_threshold: 100 } },
    { now: new Date("2026-11-30T06:00:00.000Z"), timeZone: "UTC" }
  );

  assert.equal(groups[0].activities.length, 1);
  assert.equal(groups[0].activities[0].entry.activity, "walking");
  assert.equal(groups[0].activities[0].status, "already_scheduled");
});

test("reports custom activities without inferring an AQI threshold", () => {
  const groups = buildWeeklyScheduleRecommendations(
    [{
      day: "monday",
      activity: "custom",
      custom_activity_name: "Gardening",
      start_hour: 7,
      end_hour: 10,
      duration_minutes: 45,
    }],
    forecastFrom(7, [45, 50, 55], "2026-11-30"),
    {},
    { now: new Date("2026-11-30T06:00:00.000Z"), timeZone: "UTC" }
  );

  assert.equal(groups[0].activities[0].status, "unclassified");
  assert.equal(groups[0].activities[0].activityName, "Gardening");
  assert.deepEqual(groups[0].activities[0].slots, []);
});

test("maps forecast timestamps to local dates without inventing missing days", () => {
  assert.equal(
    getForecastDateKey("2026-11-30T00:00:00", "Asia/Kolkata"),
    "2026-11-30"
  );
  assert.equal(
    getForecastDateKey("2026-11-29T18:30:00.000Z", "Asia/Kolkata"),
    "2026-11-30"
  );
  assert.equal(
    getForecastDateKey("not-a-date", "Asia/Kolkata"),
    null
  );
});

test("keeps recommendations keyed to each selected activity", () => {
  const scheduleFor = (activity, customActivityName = "") => [{
    day: "monday",
    activity,
    ...(customActivityName ? { custom_activity_name: customActivityName } : {}),
    start_hour: 7,
    end_hour: 10,
    duration_minutes: 60,
  }];
  const forecast = forecastFrom(7, [45, 50, 55], "2026-11-30");
  const now = new Date("2026-11-30T06:00:00.000Z");

  for (const [activity, threshold] of [
    ["walking", 100],
    ["running", 100],
    ["cycling", 100],
  ]) {
    const groups = buildWeeklyScheduleRecommendations(
      scheduleFor(activity),
      forecast,
      { [`${activity}:60`]: { recommended_aqi_threshold: threshold } },
      { now, timeZone: "UTC" }
    );
    assert.equal(groups[0].activities[0].entry.activity, activity);
    assert.equal(groups[0].activities[0].status, "recommended");
  }

  const custom = buildWeeklyScheduleRecommendations(
    scheduleFor("custom", "Gardening"),
    forecast,
    {},
    { now, timeZone: "UTC" }
  );
  assert.equal(custom[0].activities[0].activityName, "Gardening");
  assert.equal(custom[0].activities[0].status, "unclassified");
});
