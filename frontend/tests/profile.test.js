import assert from "node:assert/strict";
import test from "node:test";
import { getAgeGroup } from "../src/utils/profile.js";

test("derives legacy age groups from exact age boundaries", () => {
  assert.equal(getAgeGroup(17), "under_18");
  assert.equal(getAgeGroup(18), "18_60");
  assert.equal(getAgeGroup(60), "18_60");
  assert.equal(getAgeGroup(61), "above_60");
});

test("rejects non-integer or out-of-range ages", () => {
  for (const age of [0, 121, 18.5, "18", NaN]) {
    assert.equal(getAgeGroup(age), null);
  }
});
