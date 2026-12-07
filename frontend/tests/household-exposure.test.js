import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateHouseholdAssessment,
  EMPTY_HOUSEHOLD_PROFILE,
  getHouseholdOverviewSections,
} from "../src/utils/householdExposure.js";

function household(overrides = {}) {
  return {
    ...EMPTY_HOUSEHOLD_PROFILE,
    cooking: {
      ...EMPTY_HOUSEHOLD_PROFILE.cooking,
      ...overrides.cooking,
    },
    sources: overrides.sources || [],
    indoor_hours: overrides.indoor_hours ?? null,
    environment: {
      ...EMPTY_HOUSEHOLD_PROFILE.environment,
      ...overrides.environment,
    },
    other_sources: overrides.other_sources || "",
    other_protection: overrides.other_protection || "",
  };
}

test("electric cooking and reported ventilation produce a lower qualitative concern", () => {
  const result = calculateHouseholdAssessment(household({
    cooking: {
      fuels: ["electricity"],
      frequency: "once_daily",
      visible_smoke: "no",
      smoke_spreads: "no",
      ventilation: ["windows", "exhaust_fan"],
    },
    environment: { exhaust_fan: "yes" },
  }));

  assert.equal(result.level, "lower");
  assert.ok(result.factors.some((factor) => factor.includes("Electric or induction")));
  assert.ok(!JSON.stringify(result).includes("indoor AQI"));
});

test("daily solid-fuel cooking raises concern even when smoke is not reported", () => {
  const result = calculateHouseholdAssessment(household({
    cooking: {
      fuels: ["firewood"],
      duration_minutes: 60,
      frequency: "once_daily",
      visible_smoke: "no",
      smoke_spreads: "no",
      ventilation: ["windows"],
    },
  }));
  assert.equal(result.level, "moderate");
  assert.ok(result.factors.some((factor) => factor.includes("Firewood")));
});

test("solid fuel, smoke spread, low ventilation, and frequent sources raise concern", () => {
  const result = calculateHouseholdAssessment(household({
    cooking: {
      fuels: ["firewood", "charcoal"],
      duration_minutes: 180,
      frequency: "multiple_daily",
      visible_smoke: "yes",
      smoke_spreads: "yes",
      discomfort: "sometimes",
      ventilation: ["no_proper_ventilation"],
    },
    sources: [
      { type: "mosquito_coil", frequency: "daily", duration_minutes: 120 },
      { type: "tobacco_smoke", frequency: "several_weekly", duration_minutes: 30 },
    ],
    indoor_hours: 16,
  }));

  assert.equal(result.level, "higher");
  assert.ok(result.factors.some((factor) => factor.includes("spread beyond the kitchen")));
  assert.ok(result.recommendations.some((recommendation) => recommendation.includes("tobacco smoke")));
});

test("household assessment is independent of browser-supplied health profiles", () => {
  const report = household({
    cooking: {
      fuels: ["lpg"],
      visible_smoke: "sometimes",
      ventilation: ["windows"],
    },
    sources: [{ type: "dust", frequency: "daily", duration_minutes: 30 }],
  });
  const baseline = calculateHouseholdAssessment(report);
  const withClientHealthData = calculateHouseholdAssessment(report, {
    health_conditions: { respiratory: ["asthma"] },
    sensitivities: ["dust"],
    family_profiles: [{
      relationship: "child",
      health_conditions: { respiratory: ["asthma"] },
      sensitivities: [],
    }],
  });

  assert.deepEqual(withClientHealthData, baseline);
});

test("no household conditions are not presented as a low exposure assessment", () => {
  assert.equal(calculateHouseholdAssessment(household()), null);
});

test("overview summaries use saved answers and mark missing sections accurately", () => {
  const result = getHouseholdOverviewSections(
    household({
      indoor_hours: 12,
      cooking: {
        fuels: ["electricity"],
        visible_smoke: "no",
        ventilation: ["windows"],
      },
      sources: [{ type: "incense", frequency: "daily" }],
      environment: {
        windows: "usually_open",
        air_purifier: "no",
      },
    }),
    {
      protection: {
        n95_usage: "sometimes",
      },
    }
  );

  assert.equal(result.completedCount, 5);
  assert.equal(result.categories[0].summary, "12 hours indoors per day");
  assert.match(result.categories[1].summary, /Electricity \/ induction/);
  assert.match(result.categories[2].summary, /Incense sticks/);
  assert.match(result.categories[3].summary, /Usually open/);
  assert.match(result.categories[4].summary, /N95 mask use: Sometimes/);
});

test("overview shows missing household answers as not reported without defaults", () => {
  const result = getHouseholdOverviewSections(null, null);

  assert.equal(result.completedCount, 0);
  assert.ok(result.categories.every((category) => !category.completed));
  assert.ok(result.categories.every((category) => category.summary === "Not reported"));
});
