import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateEstimatedExposure,
  calculateSimulatedConcentration,
  createDefaultSimulatorScenario,
  isValidActivityDuration,
  resetSimulatorScenario,
  updateSimulatorScenario,
} from "../src/utils/pollutionSimulator.js";

test("zero-percent adjustment preserves the current concentration", () => {
  assert.equal(calculateSimulatedConcentration(12.5, 0), 12.5);
});

test("positive and negative adjustments change concentration proportionally", () => {
  assert.equal(calculateSimulatedConcentration(20, 25), 25);
  assert.equal(calculateSimulatedConcentration(20, -50), 10);
});

test("estimated exposure uses the selected duration in hours", () => {
  assert.equal(calculateEstimatedExposure(20, 30), 10);
  assert.equal(calculateEstimatedExposure(20, 120), 40);
});

test("duration validation rejects empty, fractional, and out-of-range values", () => {
  for (const duration of ["", 0, 1.5, 1441, "not a number"]) {
    assert.equal(isValidActivityDuration(duration), false);
  }
  assert.equal(isValidActivityDuration(1), true);
  assert.equal(isValidActivityDuration(1440), true);
});

test("reset restores defaults after multiple scenario changes", () => {
  const changed = updateSimulatorScenario(
    updateSimulatorScenario(createDefaultSimulatorScenario(), {
      pm25Change: 50,
      durationMinutes: 120,
    }),
    {
      pm10Change: -25,
    }
  );

  assert.notDeepEqual(changed, createDefaultSimulatorScenario());
  assert.deepEqual(resetSimulatorScenario(), {
    pm25Change: 0,
    pm10Change: 0,
    durationMinutes: 30,
  });
});
