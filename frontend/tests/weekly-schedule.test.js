import assert from "node:assert/strict";
import test from "node:test";
import {
  COMMON_SCHEDULE_DURATIONS,
  formatScheduleHour,
  getScheduleAQIWarning,
  getScheduleLocalTime,
  hasWeeklyScheduleEntry,
  normalizeWeeklySchedule,
  updateDateSpecificScheduleEntry,
  updateWeeklyScheduleEntry,
} from "../src/utils/weeklySchedule.js";

const entry = {
  day: "monday",
  activity: "walking",
  start_hour: 6,
  end_hour: 8,
  duration_minutes: 30,
};

test("normalizes schedule form values to the activity API shape", () => {
  const result = normalizeWeeklySchedule([{
    ...entry,
    start_hour: "6",
    end_hour: "8",
    duration_minutes: "45",
  }]);

  assert.equal(result.error, "");
  assert.deepEqual(result.schedule, [{ ...entry, duration_minutes: 45 }]);
});

test("supports custom activities, notes, and standard or custom durations", () => {
  const custom = {
    ...entry,
    activity: "custom",
    custom_activity_name: "  Walking the dog  ",
    duration_minutes: "75",
    notes: "  Take the quiet route.  ",
  };
  const result = normalizeWeeklySchedule([custom]);

  assert.equal(result.error, "");
  assert.deepEqual(result.schedule, [{
    ...entry,
    activity: "custom",
    custom_activity_name: "Walking the dog",
    duration_minutes: 75,
    notes: "Take the quiet route.",
  }]);
  assert.deepEqual(COMMON_SCHEDULE_DURATIONS, [15, 30, 45, 60, 90, 120]);
});

test("editing one field preserves the selected duration and all other schedule entries", () => {
  const secondEntry = { ...entry, day: "friday", activity: "cycling" };
  const original = [entry, secondEntry];
  const updatedDay = updateWeeklyScheduleEntry(original, 0, "day", "thursday");
  const updatedDuration = updateWeeklyScheduleEntry(
    updatedDay,
    0,
    "duration_minutes",
    "90"
  );
  const updatedNotes = updateWeeklyScheduleEntry(
    updatedDuration,
    0,
    "notes",
    "Bring water."
  );

  assert.equal(updatedNotes[0].day, "thursday");
  assert.equal(updatedNotes[0].duration_minutes, "90");
  assert.equal(updatedNotes[0].notes, "Bring water.");
  assert.deepEqual(updatedNotes[1], secondEntry);
  assert.deepEqual(original, [entry, secondEntry]);
});

test("allows non-overlapping custom activities and rejects conflicting or invalid data", () => {
  const first = {
    ...entry,
    activity: "custom",
    custom_activity_name: "Gardening",
  };
  const second = {
    ...first,
    custom_activity_name: "Outdoor photography",
    start_hour: 7,
    end_hour: 9,
  };

  assert.equal(normalizeWeeklySchedule([first, second]).schedule.length, 2);
  assert.equal(normalizeWeeklySchedule([first, { ...first,
    custom_activity_name: "Outdoor photography" }]).schedule, null);
  assert.equal(
    normalizeWeeklySchedule([first, first]).schedule,
    null
  );
  assert.equal(
    normalizeWeeklySchedule([{ ...first, custom_activity_name: " " }]).schedule,
    null
  );
  assert.equal(
    normalizeWeeklySchedule([{ ...first, notes: "x".repeat(501) }]).schedule,
    null
  );
});

test("recognizes an already scheduled recommendation without treating notes as a duplicate difference", () => {
  const scheduled = {
    ...entry,
    notes: "Bring water.",
  };
  assert.equal(hasWeeklyScheduleEntry([scheduled], entry), true);
  assert.equal(
    hasWeeklyScheduleEntry([scheduled], { ...entry, start_hour: 7 }),
    false
  );
  assert.equal(hasWeeklyScheduleEntry([], entry), false);
});

test("preserves exact date-specific recommendation details and distinguishes dates", () => {
  const first = {
    ...entry,
    end_hour: 7,
    scheduled_date: "2030-01-07",
    start_time: "2030-01-07T06:30:00.000Z",
    end_time: "2030-01-07T07:00:00.000Z",
    time_zone: "UTC",
  };
  const second = {
    ...first,
    scheduled_date: "2030-01-14",
    start_time: "2030-01-14T06:30:00.000Z",
    end_time: "2030-01-14T07:00:00.000Z",
  };
  const result = normalizeWeeklySchedule([first, second]);

  assert.equal(result.error, "");
  assert.deepEqual(result.schedule, [first, second]);
  assert.equal(hasWeeklyScheduleEntry([first], first), true);
  assert.equal(hasWeeklyScheduleEntry([first], second), false);
});

test("editing a date-specific activity recalculates its local date, time, and end", () => {
  const dateSpecific = {
    ...entry,
    start_hour: 6,
    end_hour: 7,
    duration_minutes: 30,
    scheduled_date: "2030-01-07",
    start_time: "2030-01-07T01:00:00.000Z",
    end_time: "2030-01-07T01:30:00.000Z",
    time_zone: "Asia/Kolkata",
  };
  assert.equal(getScheduleLocalTime(dateSpecific.start_time, "Asia/Kolkata"), "06:30");

  const changedDate = updateDateSpecificScheduleEntry(
    [dateSpecific],
    0,
    "scheduled_date",
    "2030-01-08"
  );
  const changedTime = updateDateSpecificScheduleEntry(
    changedDate,
    0,
    "start_time_local",
    "09:15"
  );
  const changedDuration = updateDateSpecificScheduleEntry(
    changedTime,
    0,
    "duration_minutes",
    "60"
  )[0];

  assert.equal(changedDuration.day, "tuesday");
  assert.equal(changedDuration.scheduled_date, "2030-01-08");
  assert.equal(changedDuration.start_hour, 9);
  assert.equal(changedDuration.duration_minutes, 60);
  assert.equal(changedDuration.start_time, "2030-01-08T03:45:00.000Z");
  assert.equal(changedDuration.end_time, "2030-01-08T04:45:00.000Z");
  assert.equal(changedDuration.end_hour, 11);
  assert.equal(normalizeWeeklySchedule([changedDuration]).error, "");
});

test("rejects incomplete or inconsistent date-specific schedule details", () => {
  const dateSpecific = {
    ...entry,
    scheduled_date: "2030-01-07",
    start_time: "2030-01-07T06:30:00.000Z",
    end_time: "2030-01-07T07:00:00.000Z",
    time_zone: "UTC",
  };
  const invalidSchedules = [
    [{ ...dateSpecific, end_time: undefined }],
    [{ ...dateSpecific, end_time: "2030-01-07T07:15:00.000Z" }],
    [{ ...dateSpecific, time_zone: "Not/AZone" }],
    [{ ...dateSpecific, day: "tuesday" }],
  ];

  for (const schedule of invalidSchedules) {
    assert.equal(normalizeWeeklySchedule(schedule).schedule, null);
  }
});

test("rejects invalid time ranges, durations, activities, and duplicate entries", () => {
  const invalidSchedules = [
    [{ ...entry, start_hour: "" }],
    [{ ...entry, end_hour: 6 }],
    [{ ...entry, duration_minutes: 0 }],
    [{ ...entry, end_hour: 6, duration_minutes: 60 }],
    [{ ...entry, activity: "unknown" }],
    [entry, entry],
  ];

  for (const schedule of invalidSchedules) {
    assert.equal(normalizeWeeklySchedule(schedule).schedule, null);
  }
});

test("preserves server activity identifiers and timestamps", () => {
  const identified = {
    ...entry,
    id: "activity-123",
    created_at: "2030-01-01T10:00:00.000Z",
    updated_at: "2030-01-02T10:00:00.000Z",
  };
  assert.deepEqual(normalizeWeeklySchedule([identified]).schedule, [identified]);
  assert.equal(
    normalizeWeeklySchedule([identified, { ...identified, day: "friday" }])
      .schedule,
    null
  );
});

test("accepts any positive whole-minute duration within the schedule window", () => {
  const result = normalizeWeeklySchedule([{
    ...entry,
    start_hour: 7,
    end_hour: 8,
    duration_minutes: "1",
  }]);

  assert.equal(result.error, "");
  assert.equal(result.schedule[0].duration_minutes, 1);
});

test("normalizes legacy capitalized weekday labels", () => {
  const result = normalizeWeeklySchedule([{ ...entry, day: "Monday" }]);

  assert.equal(result.error, "");
  assert.equal(result.schedule[0].day, "monday");
});

test("allows an empty schedule and formats midnight and end-of-day", () => {
  assert.deepEqual(normalizeWeeklySchedule([]), { schedule: [], error: "" });
  assert.equal(formatScheduleHour(0), "00:00");
  assert.equal(formatScheduleHour(24), "00:00");
});

test("warns when the forecast exceeds the scheduled activity boundary", () => {
  const scheduledStart = new Date(2030, 0, 7, 6);
  const warning = getScheduleAQIWarning(
    entry,
    [{
      forecast_time: scheduledStart.toISOString(),
      predicted_us_aqi: 145,
    }],
    120,
    new Date(2030, 0, 7, 5)
  );

  assert.match(warning, /AQI 145/);
  assert.match(warning, /schedule has not been changed/);
  assert.equal(
    getScheduleAQIWarning(
      entry,
      [{
        forecast_time: scheduledStart.toISOString(),
        predicted_us_aqi: 100,
      }],
      120,
      new Date(2030, 0, 7, 5)
    ),
    ""
  );
});

test("does not assign AQI guidance to an unclassified custom activity", () => {
  const customEntry = {
    ...entry,
    activity: "custom",
    custom_activity_name: "Gardening",
  };
  const warning = getScheduleAQIWarning(
    customEntry,
    [{
      forecast_time: new Date(2030, 0, 7, 6).toISOString(),
      predicted_us_aqi: 300,
    }],
    undefined,
    new Date(2030, 0, 7, 5)
  );

  assert.equal(warning, "");
});
