export const DEFAULT_SIMULATOR_SCENARIO = Object.freeze({
  pm25Change: 0,
  pm10Change: 0,
  durationMinutes: 30,
});

export function createDefaultSimulatorScenario() {
  return { ...DEFAULT_SIMULATOR_SCENARIO };
}

export function updateSimulatorScenario(current, updates) {
  return { ...current, ...updates };
}

export function resetSimulatorScenario() {
  return createDefaultSimulatorScenario();
}

export function isValidActivityDuration(durationMinutes) {
  if (durationMinutes === "" || durationMinutes == null) return false;
  const duration = Number(durationMinutes);
  return Number.isInteger(duration) && duration >= 1 && duration <= 1440;
}

export function parseOutdoorExposureHours(value) {
  if (value === null || value === undefined || String(value).trim() === "") {
    return null;
  }
  const hours = Number(value);
  return Number.isFinite(hours) && hours >= 0 && hours <= 24
    ? hours
    : null;
}

export function calculateSimulatedConcentration(concentration, changePercent) {
  if (
    !Number.isFinite(Number(concentration)) ||
    Number(concentration) < 0 ||
    !Number.isFinite(Number(changePercent))
  ) {
    return null;
  }

  return Math.max(
    0,
    Number(concentration) * (1 + Number(changePercent) / 100)
  );
}

export function calculateEstimatedExposure(
  simulatedConcentration,
  durationMinutes
) {
  if (
    !isValidActivityDuration(durationMinutes) ||
    !Number.isFinite(simulatedConcentration) ||
    simulatedConcentration < 0
  ) {
    return null;
  }

  return simulatedConcentration * (Number(durationMinutes) / 60);
}

function parseActualConcentration(value) {
  if (
    (typeof value !== "number" && typeof value !== "string") ||
    (typeof value === "string" && value.trim() === "")
  ) {
    return null;
  }

  const concentration = Number(value);
  return Number.isFinite(concentration) && concentration >= 0
    ? concentration
    : null;
}

export function getActualConcentrations(pollutants) {
  return {
    pm25: parseActualConcentration(pollutants?.pm2_5),
    pm10: parseActualConcentration(pollutants?.pm10),
  };
}
