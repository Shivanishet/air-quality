import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateEstimatedExposure,
  calculateSimulatedConcentration,
  createDefaultSimulatorScenario,
  getActualConcentrations,
  isValidActivityDuration,
  parseOutdoorExposureHours,
  resetSimulatorScenario,
  updateSimulatorScenario,
} from "../src/utils/pollutionSimulator.js";

test("zero-percent adjustment preserves the current concentration", () => {
  assert.equal(calculateSimulatedConcentration(12.5, 0), 12.5);
});

test("actual concentrations come only from the current pollutant fields", () => {
  assert.deepEqual(
    getActualConcentrations({ pm2_5: 12.5, pm10: 24 }),
    { pm25: 12.5, pm10: 24 }
  );
  assert.deepEqual(
    getActualConcentrations({ pm2_5: null, pm10: "" }),
    { pm25: null, pm10: null }
  );
  assert.deepEqual(
    getActualConcentrations(undefined),
    { pm25: null, pm10: null }
  );
  assert.deepEqual(
    getActualConcentrations({ pm2_5: -1, pm10: Number.NaN, us_aqi: 180 }),
    { pm25: null, pm10: null }
  );
  assert.deepEqual(
    getActualConcentrations({ pm2_5: 0, pm10: "5.5" }),
    { pm25: 0, pm10: 5.5 }
  );
});

test("positive and negative adjustments change concentration proportionally", () => {
  assert.equal(calculateSimulatedConcentration(20, 25), 25);
  assert.equal(calculateSimulatedConcentration(20, -50), 10);
});

test("requested increase and decrease adjustments are applied to each pollutant", () => {
  const baseline = 35.7;
  const cases = [
    [0, 35.7],
    [20, 42.84],
    [50, 53.55],
    [-20, 28.56],
    [-50, 17.85],
  ];

  for (const [percent, expected] of cases) {
    assert.ok(
      Math.abs(calculateSimulatedConcentration(baseline, percent) - expected) <
        0.000001,
      `${percent}% should produce ${expected}`
    );
  }
});

test("simulated concentrations cannot become negative", () => {
  assert.equal(calculateSimulatedConcentration(20, -200), 0);
});

test("estimated exposure uses the selected duration in hours", () => {
  assert.equal(calculateEstimatedExposure(20, 30), 10);
  assert.equal(calculateEstimatedExposure(20, 120), 40);
  assert.equal(calculateEstimatedExposure(20, 15), 5);
  assert.equal(calculateEstimatedExposure(20, 240), 80);
});

test("outdoor exposure hours accept only values from zero through 24", () => {
  assert.equal(parseOutdoorExposureHours("0"), 0);
  assert.equal(parseOutdoorExposureHours("2.5"), 2.5);
  assert.equal(parseOutdoorExposureHours("24"), 24);
  for (const value of ["", " ", "-1", "24.5", "NaN", "no"]) {
    assert.equal(parseOutdoorExposureHours(value), null);
  }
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

test("reset after either direction restores baseline concentrations and exposure", () => {
  for (const adjustment of [50, -50]) {
    const changed = updateSimulatorScenario(createDefaultSimulatorScenario(), {
      pm25Change: adjustment,
      pm10Change: adjustment,
      durationMinutes: 90,
    });
    assert.notEqual(calculateSimulatedConcentration(30, changed.pm25Change), 30);

    const reset = resetSimulatorScenario();
    assert.equal(calculateSimulatedConcentration(30, reset.pm25Change), 30);
    assert.equal(calculateSimulatedConcentration(25, reset.pm10Change), 25);
    assert.equal(
      calculateEstimatedExposure(30, reset.durationMinutes),
      calculateEstimatedExposure(30, 30)
    );
  }
});
