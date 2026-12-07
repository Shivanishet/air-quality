import test from "node:test";
import assert from "node:assert/strict";

import {
  formatMeasuredValue,
  getSeverityMeta,
  POLLUTANT_PROFILES,
} from "../src/utils/pollutantAssessment.js";

test("pollutant display includes every supported pollutant", () => {
  assert.deepEqual(
    Object.keys(POLLUTANT_PROFILES),
    ["pm2_5", "pm10", "nitrogen_dioxide", "sulphur_dioxide", "carbon_monoxide", "ozone"]
  );
});

test("severity colors distinguish all supported levels", () => {
  assert.equal(getSeverityMeta("Low").color, "#15803D");
  assert.equal(getSeverityMeta("Moderate").progress, 50);
  assert.equal(getSeverityMeta("High").progress, 75);
  assert.equal(getSeverityMeta("Very High").progress, 100);
  assert.equal(getSeverityMeta("Assessment unavailable").progress, 0);
});

test("missing and invalid values remain unavailable", () => {
  assert.equal(formatMeasuredValue(null), "--");
  assert.equal(formatMeasuredValue(""), "--");
  assert.equal(formatMeasuredValue("not-a-number"), "--");
});
