import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_AIR_QUALITY_LOCATION,
  buildLocationContext,
  createLocationFromCity,
  getCurrentBrowserPosition,
  normalizeSelectedLocation,
  parseStoredSelectedLocation,
  resolveAirQualityLocation,
  selectedLocationStorageKey,
} from "./location.js";

test("location preference falls back through profile location to Bengaluru", () => {
  const profileLocation = {
    name: "Mysuru",
    latitude: 12.2958,
    longitude: 76.6394,
  };

  assert.equal(
    resolveAirQualityLocation(null, profileLocation).source,
    "profile"
  );
  assert.equal(
    resolveAirQualityLocation(null, null),
    DEFAULT_AIR_QUALITY_LOCATION
  );
});

test("manual city selection retains coordinates and uses a coordinate timezone", () => {
  assert.deepEqual(
    createLocationFromCity({
      name: "Mysuru",
      admin1: "Karnataka",
      country: "India",
      latitude: 12.2958,
      longitude: 76.6394,
      timezone: "Asia/Kolkata",
    }),
    {
      name: "Mysuru",
      admin1: "Karnataka",
      country: "India",
      latitude: 12.2958,
      longitude: 76.6394,
      timezone: "Asia/Kolkata",
      source: "manual",
      locationMode: "manual",
    }
  );
});

test("shared locations retain GPS/manual type, update time, and account scope", () => {
  const gps = normalizeSelectedLocation({
    name: "My current location",
    latitude: 12.971234,
    longitude: 77.594567,
  }, "gps");

  assert.equal(gps.source, "device");
  assert.equal(gps.selectionType, "gps");
  assert.equal(gps.locationMode, "current");
  assert.equal(Number.isFinite(Date.parse(gps.updatedAt)), true);
  assert.deepEqual(
    parseStoredSelectedLocation(JSON.stringify(gps)),
    gps
  );
  assert.notEqual(
    selectedLocationStorageKey("account-one"),
    selectedLocationStorageKey("account-two")
  );
  assert.equal(parseStoredSelectedLocation("{"), null);
});

test("manual point-of-interest selection keeps the locality in its label", () => {
  const selected = createLocationFromCity({
    name: "Silk Board",
    locality: "BTM 2nd Stage",
    district: "Bengaluru South",
    city: "Bengaluru",
    admin1: "Karnataka",
    country: "India",
    latitude: 12.9167139,
    longitude: 77.6214094,
  });

  assert.equal(
    selected.name,
    "Silk Board, BTM 2nd Stage, Bengaluru South, Bengaluru"
  );
  assert.deepEqual(
    [selected.latitude, selected.longitude],
    [12.9167139, 77.6214094]
  );
});

test("browser geolocation returns coordinates and surfaces permission denial", async () => {
  let geolocationOptions;
  const position = await getCurrentBrowserPosition({
    getCurrentPosition(success, error, options) {
      geolocationOptions = options;
      success({ coords: { latitude: 12.97123456, longitude: 77.59456789 } });
    },
  }, { maximumAge: 0 });
  assert.deepEqual(position, { latitude: 12.97123456, longitude: 77.59456789 });
  assert.equal(geolocationOptions.maximumAge, 0);

  await assert.rejects(
    getCurrentBrowserPosition({
      getCurrentPosition(success, error) {
        error({ code: 1 });
      },
    }),
    /permission was denied/i
  );
});

test("assistant context includes reported area and readings but never coordinates", () => {
  const context = buildLocationContext(
    {
      name: "Indiranagar",
      admin1: "Karnataka",
      country: "India",
      latitude: 12.98,
      longitude: 77.64,
    },
    {
      us_aqi: 72,
      category: "Moderate",
      timestamp: "2026-03-15T10:00:00",
      pollutants: { pm2_5: 18 },
    }
  );

  assert.match(context, /Indiranagar, Karnataka, India/);
  assert.match(context, /AQI estimate: 72/);
  assert.doesNotMatch(context, /12\.98|77\.64/);
});
