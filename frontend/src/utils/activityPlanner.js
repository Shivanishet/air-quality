export const ACTIVITY_AQI_THRESHOLDS = Object.freeze({
  walking: 100,
  running: 75,
  cycling: 75,
  outdoor_work: 75,
});

const AGE_GROUP_REDUCTION = 10;
const SENSITIVITY_REDUCTION = Object.freeze({
  none: 0,
  asthma: 20,
  allergies: 10,
});
const ACTIVITY_LEVEL_REDUCTION = Object.freeze({
  low: 5,
  moderate: 0,
  high: 10,
});

export function getActivityAQIThreshold(activity, healthProfile, duration) {
  const baseThreshold = ACTIVITY_AQI_THRESHOLDS[activity];
  if (baseThreshold === undefined) {
    throw new Error(`Unsupported outdoor activity: ${activity}`);
  }

  const ageReduction =
    healthProfile.age_group === "under_18" ||
    healthProfile.age_group === "above_60"
      ? AGE_GROUP_REDUCTION
      : 0;
  const sensitivityReduction =
    SENSITIVITY_REDUCTION[healthProfile.respiratory_sensitivity] ?? 0;
  const activityLevelReduction =
    ACTIVITY_LEVEL_REDUCTION[healthProfile.activity_level] ?? 0;
  const durationReduction =
    duration > 1 ? Math.min(20, (duration - 1) * 5) : 0;

  return Math.max(
    0,
    baseThreshold -
      ageReduction -
      sensitivityReduction -
      activityLevelReduction -
      durationReduction
  );
}

export function findRecommendedActivitySlots(
  forecast,
  { activity, duration, healthProfile, now = new Date(), limit = 3 }
) {
  const threshold = getActivityAQIThreshold(
    activity,
    healthProfile,
    duration
  );
  const nowTime = now.getTime();
  const futureForecast = forecast
    .map((item) => ({
      ...item,
      time: new Date(item.forecast_time).getTime(),
      aqi: Number(item.predicted_us_aqi),
    }))
    .filter(
      (item) =>
        Number.isFinite(item.time) &&
        Number.isFinite(item.aqi) &&
        item.time > nowTime
    )
    .sort((a, b) => a.time - b.time);
  const slots = [];

  for (let index = 0; index <= futureForecast.length - duration; index += 1) {
    const window = futureForecast.slice(index, index + duration);
    const isConsecutive = window.every(
      (item, windowIndex) =>
        windowIndex === 0 ||
        item.time - window[windowIndex - 1].time === 60 * 60 * 1000
    );

    if (!isConsecutive) continue;

    const maximumAQI = Math.max(...window.map((item) => item.aqi));
    if (maximumAQI > threshold) continue;

    slots.push({
      start: window[0].forecast_time,
      end: new Date(window[window.length - 1].time + 60 * 60 * 1000),
      averageAQI:
        window.reduce((sum, item) => sum + item.aqi, 0) / window.length,
      maximumAQI,
    });
  }

  slots.sort(
    (a, b) => a.averageAQI - b.averageAQI || a.start.localeCompare(b.start)
  );

  return {
    slots: slots.slice(0, limit),
    threshold,
  };
}
