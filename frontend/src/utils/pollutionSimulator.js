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

export function calculateSimulatedConcentration(concentration, changePercent) {
  if (
    !Number.isFinite(Number(concentration)) ||
    Number(concentration) < 0 ||
    !Number.isFinite(Number(changePercent))
  ) {
    return null;
  }

  return Number(concentration) * (1 + Number(changePercent) / 100);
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
