export const WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

export const COMMON_SCHEDULE_DURATIONS = [15, 30, 45, 60, 90, 120];
export const MAX_SCHEDULE_ACTIVITY_NAME_LENGTH = 80;
export const MAX_SCHEDULE_NOTES_LENGTH = 500;

const ACTIVITIES = new Set([
  "walking",
  "running",
  "cycling",
  "outdoor_work",
  "custom",
]);

function isIntegerInRange(value, minimum, maximum) {
  if (typeof value === "string" && value.trim() === "") return false;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= minimum && parsed <= maximum;
}

function getScheduleEntrySignature(entry) {
  return [
    entry.day,
    entry.activity,
    entry.custom_activity_name?.trim().toLowerCase() || "",
    Number(entry.start_hour),
    Number(entry.end_hour),
    Number(entry.duration_minutes),
    entry.scheduled_date || "",
    entry.start_time || "",
    entry.end_time || "",
    entry.time_zone || "",
  ].join(":");
}

function getLocalScheduleInterval(entry) {
  if (!entry.scheduled_date) {
    return {
      day: entry.day,
      start: Number(entry.start_hour) * 60,
      end: Number(entry.start_hour) * 60 + Number(entry.duration_minutes),
    };
  }

  const start = Date.parse(entry.start_time);
  const end = Date.parse(entry.end_time);
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: entry.time_zone,
      weekday: "long",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const parts = (timestamp) => Object.fromEntries(
      formatter.formatToParts(new Date(timestamp))
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, part.value])
    );
    const startParts = parts(start);
    const endParts = parts(end);
    return {
      date: `${startParts.year}-${startParts.month}-${startParts.day}`,
      day: startParts.weekday.toLowerCase(),
      start: Number(startParts.hour) * 60 + Number(startParts.minute),
      end: `${endParts.year}-${endParts.month}-${endParts.day}` !==
        entry.scheduled_date
        ? 24 * 60
        : Number(endParts.hour) * 60 + Number(endParts.minute),
    };
  } catch {
    return null;
  }
}

function getZonedParts(timestamp, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(timestamp));
  return Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
}

function localDateTimeToTimestamp(dateValue, timeValue, timeZone) {
  const dateParts = dateValue.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const timeParts = timeValue.match(/^(\d{2}):(\d{2})$/);
  if (!dateParts || !timeParts) return Number.NaN;
  const [, year, month, day] = dateParts.map(Number);
  const [, hour, minute] = timeParts.map(Number);
  const localAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  if (
    new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) !==
      dateValue ||
    hour > 23 ||
    minute > 59
  ) {
    return Number.NaN;
  }
  let timestamp = localAsUtc;
  try {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const observed = getZonedParts(timestamp, timeZone);
      const observedAsUtc = Date.UTC(
        Number(observed.year),
        Number(observed.month) - 1,
        Number(observed.day),
        Number(observed.hour),
        Number(observed.minute)
      );
      const adjustment = localAsUtc - observedAsUtc;
      if (adjustment === 0) return timestamp;
      timestamp += adjustment;
    }
  } catch {
    return Number.NaN;
  }
  const observed = getZonedParts(timestamp, timeZone);
  return Number(observed.year) === year &&
    Number(observed.month) === month &&
    Number(observed.day) === day &&
    Number(observed.hour) === hour &&
    Number(observed.minute) === minute
    ? timestamp
    : Number.NaN;
}

export function getScheduleLocalTime(timestamp, timeZone) {
  const parts = getZonedParts(Date.parse(timestamp), timeZone);
  return `${parts.hour}:${parts.minute}`;
}

export function updateDateSpecificScheduleEntry(schedule, index, field, value) {
  return schedule.map((entry, entryIndex) => {
    if (entryIndex !== index) return entry;
    const scheduledDate = field === "scheduled_date"
      ? value
      : entry._draftScheduledDate ?? entry.scheduled_date;
    const startTime = field === "start_time_local"
      ? value
      : entry._draftStartTime ?? getScheduleLocalTime(
        entry.start_time,
        entry.time_zone
      );
    const duration = field === "duration_minutes"
      ? value
      : entry.duration_minutes;
    const updatedBase = {
      ...entry,
      duration_minutes: duration,
    };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate || "")) {
      return { ...updatedBase, _draftScheduledDate: scheduledDate };
    }
    if (!/^\d{2}:\d{2}$/.test(startTime || "")) {
      return { ...updatedBase, _draftStartTime: startTime };
    }
    if (!Number.isInteger(Number(duration)) || Number(duration) <= 0) {
      return updatedBase;
    }
    const startTimestamp = localDateTimeToTimestamp(
      scheduledDate,
      startTime,
      entry.time_zone
    );
    if (!Number.isFinite(startTimestamp)) {
      return { ...updatedBase, _draftStartTime: startTime };
    }

    const endTimestamp =
      startTimestamp + Number(duration) * 60 * 1000;
    const startParts = getZonedParts(startTimestamp, entry.time_zone);
    const endParts = getZonedParts(endTimestamp, entry.time_zone);
    const localEndDate =
      `${endParts.year}-${endParts.month}-${endParts.day}`;
    const endHour = localEndDate !== scheduledDate
      ? 24
      : Math.min(
        24,
        Math.max(
          Number(startParts.hour) + 1,
          Number(endParts.hour) + (Number(endParts.minute) ? 1 : 0)
        )
      );
    const updated = {
      ...updatedBase,
      day: startParts.weekday.toLowerCase(),
      start_hour: Number(startParts.hour),
      end_hour: endHour,
      duration_minutes: Number(duration),
      scheduled_date: scheduledDate,
      start_time: new Date(startTimestamp).toISOString(),
      end_time: new Date(endTimestamp).toISOString(),
    };
    delete updated._draftScheduledDate;
    delete updated._draftStartTime;
    return updated;
  });
}

function scheduleEntriesConflict(first, second) {
  const firstInterval = getLocalScheduleInterval(first);
  const secondInterval = getLocalScheduleInterval(second);
  if (!firstInterval || !secondInterval) return false;
  if (firstInterval.day !== secondInterval.day) return false;
  if (firstInterval.date && secondInterval.date &&
      firstInterval.date !== secondInterval.date) {
    return false;
  }
  if (firstInterval.date && second.scheduled_date &&
      firstInterval.date !== secondInterval.date) {
    return false;
  }
  if (secondInterval.date && first.scheduled_date &&
      secondInterval.date !== firstInterval.date) {
    return false;
  }
  return firstInterval.start < secondInterval.end &&
    secondInterval.start < firstInterval.end;
}

function validDateSpecificDetails(entry) {
  const dateFields = [
    entry.scheduled_date,
    entry.start_time,
    entry.end_time,
    entry.time_zone,
  ];
  if (dateFields.every((value) => value === undefined)) return true;
  if (!dateFields.every((value) => typeof value === "string" && value.trim())) {
    return false;
  }

  const dateMatch = entry.scheduled_date.match(
    /^(\d{4})-(\d{2})-(\d{2})$/
  );
  const hasExplicitOffset = (value) => /(?:Z|[+-]\d{2}:\d{2})$/i.test(value);
  const start = Date.parse(entry.start_time);
  const end = Date.parse(entry.end_time);
  if (
    !dateMatch ||
    !hasExplicitOffset(entry.start_time) ||
    !hasExplicitOffset(entry.end_time) ||
    !Number.isFinite(start) ||
    !Number.isFinite(end)
  ) return false;
  const [, year, month, day] = dateMatch;
  if (
    new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)))
      .toISOString()
      .slice(0, 10) !== entry.scheduled_date ||
    end <= start ||
    end - start !== Number(entry.duration_minutes) * 60 * 1000
  ) {
    return false;
  }

  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: entry.time_zone,
      weekday: "long",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const startParts = Object.fromEntries(
      formatter.formatToParts(new Date(start))
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, part.value])
    );
    const endParts = Object.fromEntries(
      formatter.formatToParts(new Date(end))
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, part.value])
    );
    const endDate =
      `${endParts.year}-${endParts.month}-${endParts.day}`;
    const expectedEndHour = Math.min(
      24,
      Math.max(
        Number(startParts.hour) + 1,
        endDate !== entry.scheduled_date
          ? 24
          : Number(endParts.hour) + (Number(endParts.minute) ? 1 : 0)
      )
    );
    return (
      `${startParts.year}-${startParts.month}-${startParts.day}` ===
        entry.scheduled_date &&
      startParts.weekday.toLowerCase() === entry.day &&
      Number(entry.start_hour) === Number(startParts.hour) &&
      Number(entry.end_hour) === expectedEndHour
    );
  } catch {
    return false;
  }
}

export function hasWeeklyScheduleEntry(schedule, entry) {
  if (!Array.isArray(schedule) || !entry) return false;
  const signature = getScheduleEntrySignature(entry);
  return schedule.some(
    (scheduledEntry) =>
      scheduledEntry && getScheduleEntrySignature(scheduledEntry) === signature
  );
}

export function updateWeeklyScheduleEntry(schedule, index, field, value) {
  return schedule.map((entry, entryIndex) =>
    entryIndex === index ? { ...entry, [field]: value } : entry
  );
}

export function normalizeWeeklySchedule(schedule) {
  if (!Array.isArray(schedule) || schedule.length > 21) {
    return {
      schedule: null,
      error: "Your schedule must contain no more than 21 activities.",
      errors: [],
    };
  }

  const normalized = [];
  const seen = new Set();
  const seenIds = new Set();
  for (const [index, entry] of schedule.entries()) {
    const normalizedDay =
      typeof entry?.day === "string" ? entry.day.trim().toLowerCase() : "";
    const customActivityName =
      typeof entry?.custom_activity_name === "string"
        ? entry.custom_activity_name.trim()
        : "";
    const notes = entry?.notes;
    const invalid = (field, message) => ({
      schedule: null,
      error: message,
      errors: [{ index, field, message }],
    });
    if (!entry || !ACTIVITIES.has(entry.activity)) {
      return invalid("activity", "Choose a supported activity.");
    }
    if (!WEEKDAYS.includes(normalizedDay)) {
      return invalid("day", "Choose a valid day.");
    }
    if (
      entry.activity === "custom" &&
      (!customActivityName ||
        customActivityName.length > MAX_SCHEDULE_ACTIVITY_NAME_LENGTH)
    ) {
      return invalid(
        "custom_activity_name",
        "Enter a custom activity name using 1 to 80 characters."
      );
    }
    if (!isIntegerInRange(entry.start_hour, 0, 23)) {
      return invalid("start_hour", "Choose a valid start time.");
    }
    if (
      !isIntegerInRange(entry.end_hour, 1, 24) ||
      Number(entry.end_hour) <= Number(entry.start_hour)
    ) {
      return invalid("end_hour", "Choose an end time after the start time.");
    }
    if (!isIntegerInRange(entry.duration_minutes, 1, 360)) {
      return invalid(
        "duration_minutes",
        "Duration must be a positive whole number of minutes up to 360."
      );
    }
    if (
      Number(entry.duration_minutes) >
      (Number(entry.end_hour) - Number(entry.start_hour)) * 60
    ) {
      return invalid(
        "duration_minutes",
        "Duration must fit within the selected time window."
      );
    }
    if (
      entry._draftScheduledDate !== undefined &&
      !/^\d{4}-\d{2}-\d{2}$/.test(entry._draftScheduledDate)
    ) {
      return invalid("scheduled_date", "Choose a valid activity date.");
    }
    if (entry._draftScheduledDate !== undefined) {
      return invalid(
        "scheduled_date",
        "Choose a date and time that exists in the selected timezone."
      );
    }
    if (entry._draftStartTime !== undefined) {
      return invalid("start_time", "Choose a valid local start time.");
    }
    if (!validDateSpecificDetails({ ...entry, day: normalizedDay })) {
      return invalid(
        "scheduled_date",
        "The recommended date, time, duration, and timezone must be valid."
      );
    }
    if (
      notes != null &&
      (typeof notes !== "string" || notes.length > MAX_SCHEDULE_NOTES_LENGTH)
    ) {
      return invalid("notes", "Notes must be 500 characters or fewer.");
    }

    const item = {
      day: normalizedDay,
      activity: entry.activity,
      start_hour: Number(entry.start_hour),
      end_hour: Number(entry.end_hour),
      duration_minutes: Number(entry.duration_minutes),
    };
    if (entry.activity === "custom") {
      item.custom_activity_name = customActivityName;
    }
    if (typeof notes === "string" && notes.trim()) {
      item.notes = notes.trim();
    }
    if (entry.scheduled_date !== undefined) {
      item.scheduled_date = entry.scheduled_date;
      item.start_time = entry.start_time;
      item.end_time = entry.end_time;
      item.time_zone = entry.time_zone;
    }
    if (entry.id !== undefined) {
      if (
        typeof entry.id !== "string" ||
        !entry.id.trim() ||
        entry.id.length > 64 ||
        seenIds.has(entry.id)
      ) {
        return {
          schedule: null,
          error: "Each activity must have a valid saved identifier.",
          errors: [{ index, field: "activity", message: "Invalid saved activity." }],
        };
      }
      item.id = entry.id;
      seenIds.add(entry.id);
    }
    for (const timestampField of ["created_at", "updated_at"]) {
      if (entry[timestampField] !== undefined) {
        if (
          typeof entry[timestampField] !== "string" ||
          !Number.isFinite(Date.parse(entry[timestampField]))
        ) {
          return {
            schedule: null,
            error: "Saved activity timestamps are invalid.",
            errors: [{
              index,
              field: "activity",
              message: "Saved activity timestamps are invalid.",
            }],
          };
        }
        item[timestampField] = entry[timestampField];
      }
    }
    const signature = getScheduleEntrySignature(item);
    if (seen.has(signature)) {
      return {
        schedule: null,
        error: "Remove duplicate activities from your schedule.",
      };
    }
    const conflictingIndex = normalized.findIndex((previous) =>
      scheduleEntriesConflict(previous, item)
    );
    if (conflictingIndex !== -1) {
      return {
        schedule: null,
        error: "Activity times cannot overlap with another saved activity.",
        errors: [{
          index,
          field: "start_hour",
          message: "This time overlaps another saved activity.",
        }, {
          index: conflictingIndex,
          field: "start_hour",
          message: "This time overlaps another saved activity.",
        }],
      };
    }
    seen.add(signature);
    normalized.push(item);
  }

  return { schedule: normalized, error: "" };
}

export function formatScheduleHour(hour) {
  const normalizedHour = Number(hour);
  if (!Number.isInteger(normalizedHour) || normalizedHour < 0 || normalizedHour > 24) {
    return "";
  }
  const displayHour = normalizedHour % 24;
  return `${String(displayHour).padStart(2, "0")}:00`;
}

export function getScheduleAQIWarning(entry, forecast, threshold, now = new Date()) {
  if (!Number.isFinite(threshold) || !Array.isArray(forecast)) return "";

  const scheduledForecast = forecast.find((item) => {
    const timestamp = new Date(item.forecast_time).getTime();
    if (!Number.isFinite(timestamp) || timestamp <= now.getTime()) return false;
    const date = new Date(timestamp);
    return (
      date.toLocaleDateString("en-US", { weekday: "long" }).toLowerCase() ===
        entry.day &&
      date.getHours() === entry.start_hour
    );
  });
  if (!scheduledForecast) return "";

  const aqi = Number(scheduledForecast.predicted_us_aqi);
  if (!Number.isFinite(aqi) || aqi <= threshold) return "";
  return (
    `The latest forecast at your scheduled start is AQI ${aqi}, above your ` +
    `personalized planning boundary of ${threshold}. Review the recommendations; ` +
    "your schedule has not been changed."
  );
}
