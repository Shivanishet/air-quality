const HOUR_MS = 60 * 60 * 1000;

function getLocalDateKey({ year, month, day }) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function getCurrentWeekDateEntries(now = new Date(), timeZone = "UTC") {
  const timestamp = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (!Number.isFinite(timestamp)) {
    throw new TypeError("A valid current date is required.");
  }

  const localNow = getLocalParts(timestamp, timeZone);
  const todayDateKey = getLocalDateKey(localNow);
  const localDateAsUtc = Date.UTC(
    localNow.year,
    localNow.month - 1,
    localNow.day
  );
  const mondayOffset = (new Date(localDateAsUtc).getUTCDay() + 6) % 7;
  const mondayAsUtc = localDateAsUtc - mondayOffset * 24 * HOUR_MS;

  return Array.from({ length: 7 }, (_, index) => {
    const utcDate = new Date(mondayAsUtc + index * 24 * HOUR_MS);
    const dateParts = {
      year: utcDate.getUTCFullYear(),
      month: utcDate.getUTCMonth() + 1,
      day: utcDate.getUTCDate(),
    };
    const dateKey = getLocalDateKey(dateParts);
    const dateLabel = new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
    }).format(utcDate);
    const day = new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      weekday: "long",
    }).format(utcDate).toLowerCase();

    return {
      day,
      dateKey,
      dateLabel,
      period:
        dateKey === todayDateKey
          ? "today"
          : dateKey < todayDateKey
            ? "past"
            : "future",
    };
  });
}

export function getForecastDateKey(forecastTime, timeZone = "UTC") {
  const timestamp = parseForecastTime(forecastTime, timeZone);
  return Number.isFinite(timestamp)
    ? getLocalDateKey(getLocalParts(timestamp, timeZone))
    : null;
}

function getLocalParts(timestamp, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(timestamp));
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return {
    weekday: values.weekday.toLowerCase(),
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

function localDateTimeToTimestamp(parts, timeZone) {
  const localAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute || 0,
    parts.second || 0
  );
  let timestamp = localAsUtc;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const observed = getLocalParts(timestamp, timeZone);
    const observedAsUtc = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
      observed.second
    );
    const adjustment = localAsUtc - observedAsUtc;
    if (adjustment === 0) return timestamp;
    timestamp += adjustment;
  }

  const observed = getLocalParts(timestamp, timeZone);
  return (
    observed.year === parts.year &&
    observed.month === parts.month &&
    observed.day === parts.day &&
    observed.hour === parts.hour &&
    observed.minute === (parts.minute || 0) &&
    observed.second === (parts.second || 0)
  )
    ? timestamp
    : Number.NaN;
}

function parseForecastTime(value, timeZone) {
  if (typeof value !== "string") return Number.NaN;
  if (/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    return Date.parse(value);
  }

  const match = value.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/
  );
  if (!match) return Number.NaN;

  const [, year, month, day, hour, minute, second = "0", fraction = ""] = match;
  const timestamp = localDateTimeToTimestamp(
    {
      year: Number(year),
      month: Number(month),
      day: Number(day),
      hour: Number(hour),
      minute: Number(minute),
      second: Number(second),
    },
    timeZone
  );
  if (!Number.isFinite(timestamp)) return timestamp;
  return timestamp + Number(`0.${fraction || "0"}`) * 1000;
}

function parseAQI(value) {
  if (
    value === null ||
    value === undefined ||
    (typeof value === "string" && value.trim() === "")
  ) {
    return null;
  }
  const aqi = Number(value);
  return Number.isFinite(aqi) ? aqi : null;
}

function getScheduleEndTimestamp(localDate, endHour, timeZone) {
  const endDate = new Date(
    Date.UTC(localDate.year, localDate.month - 1, localDate.day)
  );
  if (endHour === 24) endDate.setUTCDate(endDate.getUTCDate() + 1);
  return localDateTimeToTimestamp(
    {
      year: endDate.getUTCFullYear(),
      month: endDate.getUTCMonth() + 1,
      day: endDate.getUTCDate(),
      hour: endHour === 24 ? 0 : endHour,
    },
    timeZone
  );
}

function emptyResult(threshold, reason) {
  return { slots: [], threshold, reason };
}

function getScheduleBlockedInterval(entry, dateKey, timeZone) {
  if (entry.scheduled_date) {
    if (entry.scheduled_date !== dateKey) return null;
    const start = Date.parse(entry.start_time);
    const end = Date.parse(entry.end_time);
    return Number.isFinite(start) && Number.isFinite(end) && end > start
      ? { start, end }
      : null;
  }
  if (!entry.day || !Number.isInteger(Number(entry.start_hour)) ||
      !Number.isFinite(Number(entry.duration_minutes))) {
    return null;
  }

  const [year, month, day] = dateKey.split("-").map(Number);
  const startHour = Number(entry.start_hour);
  const start = localDateTimeToTimestamp(
    { year, month, day, hour: startHour },
    timeZone
  );
  const end = start + Number(entry.duration_minutes) * 60 * 1000;
  return Number.isFinite(start) && Number.isFinite(end) && end > start
    ? { start, end }
    : null;
}

export function buildWeeklyScheduleRecommendations(
  schedule,
  forecast,
  thresholds,
  {
    now = new Date(),
    timeZone = "UTC",
    forecastStatus = "loaded",
    thresholdsLoading = false,
  } = {}
) {
  const week = getCurrentWeekDateEntries(now, timeZone);
  const savedSchedule = Array.isArray(schedule) ? schedule : [];
  const forecastRows = Array.isArray(forecast) ? forecast : [];
  const thresholdData = thresholds && typeof thresholds === "object"
    ? thresholds
    : {};

  return week.map((date) => {
    const entries = savedSchedule.filter((entry) =>
      entry.scheduled_date
        ? entry.scheduled_date === date.dateKey
        : entry.day === date.day
    );
    if (!entries.length) {
      return { ...date, status: "no_activity", activities: [] };
    }

    const activities = entries.map((entry) => {
      const base = {
        entry,
        activityName:
          entry.activity === "custom"
            ? entry.custom_activity_name || "Custom activity"
            : entry.activity,
        durationMinutes: Number(entry.duration_minutes),
        slots: [],
        reason: "",
      };
      if (date.period === "past") {
        return { ...base, status: "past" };
      }
      if (entry.scheduled_date === date.dateKey) {
        return { ...base, status: "already_scheduled" };
      }
      if (forecastStatus === "loading") {
        return { ...base, status: "forecast_loading" };
      }

      const dateForecast = forecastRows.filter(
        (row) => getForecastDateKey(row?.forecast_time, timeZone) === date.dateKey
      );
      if (forecastStatus === "error" || !dateForecast.length) {
        return { ...base, status: "forecast_unavailable" };
      }
      if (entry.activity === "custom") {
        return { ...base, status: "unclassified" };
      }
      if (entry.activity === "indoor") {
        return { ...base, status: "indoor_not_assessed" };
      }

      const key = `${entry.activity}:${entry.duration_minutes}`;
      const threshold = thresholdData[key]?.recommended_aqi_threshold;
      if (!Number.isFinite(threshold)) {
        return {
          ...base,
          status: thresholdsLoading ? "threshold_loading" : "threshold_unavailable",
        };
      }

      const blockedIntervals = savedSchedule
        .filter((other) => {
          if (other.day !== date.day) return false;
          return !other.scheduled_date || other.scheduled_date === date.dateKey;
        })
        .map((other) =>
          getScheduleBlockedInterval(other, date.dateKey, timeZone)
        )
        .filter(Boolean);
      const result = findRecommendedActivitySlots(dateForecast, {
        durationMinutes: base.durationMinutes,
        threshold,
        now,
        day: date.day,
        blockedIntervals,
        restrictToDate: true,
        timeZone,
        limit: 2,
        allowCurrentTimeStart: false,
      });
      if (!result.slots.length) {
        return {
          ...base,
          status:
            result.reason === "no_forecast"
              ? "forecast_unavailable"
              : "no_suitable_window",
          reason: result.reason,
        };
      }

      return {
        ...base,
        status: "recommended",
        threshold,
        slots: result.slots.map((slot) => ({
          ...slot,
          activity: entry.activity,
          day: date.day,
          scheduledDate: date.dateKey,
          durationMinutes: base.durationMinutes,
          threshold,
        })),
      };
    });

    return { ...date, status: "scheduled", activities };
  });
}

export function findRecommendedActivitySlots(
  forecast,
  {
    durationMinutes,
    threshold,
    now = new Date(),
    limit = 3,
    day,
    restrictToToday = false,
    restrictToDate = false,
    startHour,
    endHour,
    timeZone = "UTC",
    allowCurrentTimeStart = true,
    blockedIntervals = [],
  }
) {
  if (!Number.isFinite(threshold)) {
    throw new Error("A server-provided activity planning boundary is required.");
  }
  if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) {
    throw new Error("Activity duration must be a positive number of minutes.");
  }

  const durationMs = durationMinutes * 60 * 1000;
  const hasScheduleWindow =
    Number.isInteger(startHour) && Number.isInteger(endHour);
  if (
    hasScheduleWindow &&
    (startHour < 0 || endHour > 24 || endHour <= startHour)
  ) {
    return emptyResult(threshold, "insufficient_time");
  }
  if (
    hasScheduleWindow &&
    durationMinutes > (endHour - startHour) * 60
  ) {
    return emptyResult(threshold, "insufficient_time");
  }
  if (!Array.isArray(forecast) || forecast.length === 0) {
    return emptyResult(threshold, "no_forecast");
  }

  const rowsByTime = new Map();
  for (const item of forecast) {
    const timestamp = parseForecastTime(item?.forecast_time, timeZone);
    if (!Number.isFinite(timestamp)) continue;
    const aqi = parseAQI(item?.predicted_us_aqi);
    const existing = rowsByTime.get(timestamp);
    rowsByTime.set(timestamp, {
      timestamp,
      aqi:
        existing && (existing.aqi === null || aqi === null)
          ? null
          : existing
            ? Math.max(existing.aqi, aqi)
            : aqi,
      local: getLocalParts(timestamp, timeZone),
    });
  }
  const rows = [...rowsByTime.values()].sort(
    (first, second) => first.timestamp - second.timestamp
  );
  if (!rows.length) return emptyResult(threshold, "no_forecast");

  const nowTime = now.getTime();
  const nowLocal = getLocalParts(nowTime, timeZone);
  const todayDateKey = getLocalDateKey(nowLocal);
  const normalizedDay = day?.toLowerCase();
  const isMatchingDay = (parts) =>
    !normalizedDay || parts.weekday === normalizedDay;
  const isMatchingDate = (parts) =>
    !restrictToToday || getLocalDateKey(parts) === todayDateKey;
  const isInScheduledHours = (parts) =>
    !hasScheduleWindow ||
    (parts.hour >= startHour && parts.hour < endHour);
  const todayScheduleEnd =
    normalizedDay &&
    hasScheduleWindow &&
    nowLocal.weekday === normalizedDay
      ? getScheduleEndTimestamp(nowLocal, endHour, timeZone)
      : Number.NaN;

  if (Number.isFinite(todayScheduleEnd) && nowTime >= todayScheduleEnd) {
    return emptyResult(threshold, "past");
  }
  if (
    Number.isFinite(todayScheduleEnd) &&
    nowLocal.hour >= startHour &&
    nowLocal.hour < endHour &&
    todayScheduleEnd - nowTime < durationMs
  ) {
    return emptyResult(threshold, "insufficient_time");
  }

  const relevantRows = rows.filter(
    (row) =>
      isMatchingDay(row.local) &&
      isMatchingDate(row.local) &&
      isInScheduledHours(row.local)
  );
  if (!relevantRows.length) return emptyResult(threshold, "no_forecast");

  const candidateStarts = new Set(
    relevantRows
      .filter((row) => row.timestamp >= nowTime)
      .map((row) => row.timestamp)
  );
  const nowIsInScheduledHours =
    isMatchingDay(nowLocal) && isInScheduledHours(nowLocal);
  if (allowCurrentTimeStart && nowIsInScheduledHours) {
    const currentHour = rows.find(
      (row) =>
        row.timestamp <= nowTime &&
        row.timestamp + HOUR_MS > nowTime &&
        isMatchingDay(row.local) &&
        isMatchingDate(row.local) &&
        isInScheduledHours(row.local)
    );
    if (currentHour) candidateStarts.add(nowTime);
  }

  if (!candidateStarts.size) {
    return emptyResult(threshold, "no_forecast");
  }

  let completeWindows = 0;
  let incompleteWindows = false;
  let insufficientWindows = false;
  let conflictedWindows = false;
  const suitable = [];

  for (const start of candidateStarts) {
    const end = start + durationMs;
    if (blockedIntervals.some(
      (interval) =>
        Number.isFinite(interval?.start) &&
        Number.isFinite(interval?.end) &&
        start < interval.end &&
        end > interval.start
    )) {
      conflictedWindows = true;
      continue;
    }
    const localStart = getLocalParts(start, timeZone);
    if (
      restrictToDate &&
      getLocalDateKey(getLocalParts(end - 1, timeZone)) !==
        getLocalDateKey(localStart)
    ) {
      insufficientWindows = true;
      continue;
    }
    if (
      restrictToToday &&
      getLocalDateKey(getLocalParts(end - 1, timeZone)) !== todayDateKey
    ) {
      insufficientWindows = true;
      continue;
    }
    const scheduleEnd =
      normalizedDay && hasScheduleWindow && isMatchingDay(localStart)
        ? getScheduleEndTimestamp(localStart, endHour, timeZone)
        : Number.NaN;
    if (Number.isFinite(scheduleEnd) && end > scheduleEnd) {
      insufficientWindows = true;
      continue;
    }

    const hourlyReadings = [];
    let cursor = start;
    let complete = true;
    while (cursor < end) {
      const row = rows.find(
        (candidate) =>
          candidate.timestamp <= cursor &&
          candidate.timestamp + HOUR_MS > cursor
      );
      if (!row || row.aqi === null) {
        complete = false;
        break;
      }
      hourlyReadings.push(row.aqi);
      cursor = Math.min(row.timestamp + HOUR_MS, end);
    }

    if (!complete) {
      incompleteWindows = true;
      continue;
    }
    completeWindows += 1;
    const maximumAQI = Math.max(...hourlyReadings);
    if (maximumAQI > threshold) continue;

    suitable.push({
      start: new Date(start).toISOString(),
      end: new Date(end).toISOString(),
      durationMinutes,
      averageAQI:
        hourlyReadings.reduce((sum, aqi) => sum + aqi, 0) /
        hourlyReadings.length,
      maximumAQI,
      timeZone,
    });
  }

  suitable.sort(
    (first, second) =>
      first.start.localeCompare(second.start) ||
      first.averageAQI - second.averageAQI
  );

  const groupedSlots = [];
  for (const slot of suitable) {
    const previous = groupedSlots[groupedSlots.length - 1];
    if (
      previous &&
      new Date(slot.start).getTime() <= previous.lastStart + HOUR_MS
    ) {
      previous.lastStart = new Date(slot.start).getTime();
      if (
        slot.averageAQI < previous.slot.averageAQI ||
        (slot.averageAQI === previous.slot.averageAQI &&
          slot.start < previous.slot.start)
      ) {
        previous.slot = slot;
      }
    } else {
      groupedSlots.push({
        lastStart: new Date(slot.start).getTime(),
        slot,
      });
    }
  }

  const slots = groupedSlots
    .map((group) => group.slot)
    .sort(
      (first, second) =>
        first.averageAQI - second.averageAQI ||
        first.start.localeCompare(second.start)
    )
    .slice(0, Math.max(0, limit));

  if (slots.length) return { slots, threshold, reason: "" };
  if (incompleteWindows) {
    return emptyResult(threshold, "no_forecast");
  }
  if (completeWindows === 0 && insufficientWindows) {
    return emptyResult(threshold, "insufficient_time");
  }
  if (conflictedWindows && !suitable.length) {
    return emptyResult(threshold, "conflict");
  }
  if (completeWindows === 0) return emptyResult(threshold, "no_forecast");
  return emptyResult(threshold, "threshold");
}
