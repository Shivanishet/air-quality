import assert from "node:assert/strict";
import test from "node:test";
import { areEmailAlertSettingsEqual } from "../src/utils/notificationSettings.js";

const savedSettings = {
  alertsEnabled: true,
  enabled: false,
  preferences: {
    aqi: { enabled: true, threshold: 100 },
    pollutants: {
      pm2_5: { enabled: true, threshold: 15 },
      pm10: { enabled: true, threshold: 45 },
      carbon_monoxide: { enabled: true, threshold: 4000 },
      nitrogen_dioxide: { enabled: true, threshold: 25 },
      sulphur_dioxide: { enabled: true, threshold: 40 },
      ozone: { enabled: true, threshold: 100 },
    },
  },
  location: {
    name: "Mysuru",
    country: "India",
    admin1: "Karnataka",
    latitude: 12.2958,
    longitude: 76.6394,
    timezone: "Asia/Kolkata",
  },
};

test("saved settings compare equal after API normalization", () => {
  const restoredSettings = {
    ...savedSettings,
    preferences: {
      ...savedSettings.preferences,
      aqi: { enabled: true, threshold: "100.0" },
    },
    location: {
      ...savedSettings.location,
      latitude: 12.2958001,
      longitude: 76.6394001,
      source: "manual",
    },
  };

  assert.equal(areEmailAlertSettingsEqual(restoredSettings, savedSettings), true);
});

test("changes to channels, thresholds, or saved location are detected", () => {
  const changedSettings = {
    ...savedSettings,
    enabled: true,
    preferences: {
      ...savedSettings.preferences,
      aqi: { enabled: true, threshold: 110 },
    },
    location: {
      ...savedSettings.location,
      timezone: "UTC",
    },
  };

  assert.equal(areEmailAlertSettingsEqual(changedSettings, savedSettings), false);
});
