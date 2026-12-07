import test from "node:test";
import assert from "node:assert/strict";

import {
  formatReadingTimestamp,
  getAqiCategory,
  getRouteAqiSegments,
  getRouteCards,
  hasAqiValue,
  isValidRouteGeometry,
} from "./areaMap.js";

test("AQI marker categories use the backend US AQI value boundaries", () => {
  assert.equal(getAqiCategory(0).key, "good");
  assert.equal(getAqiCategory(51).key, "moderate");
  assert.equal(getAqiCategory(101).key, "sensitive");
  assert.equal(getAqiCategory(151).key, "unhealthy");
  assert.equal(getAqiCategory(201).key, "very-unhealthy");
  assert.equal(getAqiCategory(301).key, "hazardous");
  assert.equal(getAqiCategory(500).key, "hazardous");
  assert.equal(getAqiCategory(501), null);
  assert.equal(getAqiCategory(50).color, "#00e400");
  assert.equal(getAqiCategory(51).color, "#ffff00");
  assert.equal(getAqiCategory(101).color, "#ff7e00");
  assert.equal(getAqiCategory(151).color, "#ff0000");
  assert.equal(getAqiCategory(201).color, "#8f3f97");
  assert.equal(getAqiCategory(301).color, "#7e0023");
  assert.equal(getAqiCategory(null), null);
  assert.equal(getAqiCategory(undefined), null);
  assert.equal(getAqiCategory("not an AQI"), null);
  assert.equal(getAqiCategory(-1), null);
  assert.equal(hasAqiValue({ us_aqi: null }), false);
  assert.equal(hasAqiValue({ us_aqi: 72 }), true);
});

test("route cards keep provider geometry and only compare routes with sampled AQI", () => {
  const routes = [
    {
      distance_meters: 12000,
      duration_seconds: 1800,
      geometry: [[77.59, 12.97], [77.61, 12.99]],
    },
    {
      distance_meters: 14500,
      duration_seconds: 2100,
      geometry: [[77.59, 12.97], [77.62, 13]],
    },
  ];

  const withoutForecast = getRouteCards(routes);
  assert.deepEqual(withoutForecast.map((route) => route.route_index), [0, 1]);
  assert.deepEqual(withoutForecast.map((route) => route.comparison), [null, null]);

  const withSampledForecast = getRouteCards(routes, [
    {
      route_index: 1,
      geometry: routes[0].geometry,
      estimated_aqi_hours: 28.5,
      journey_conditions: [{ predicted_us_aqi: 42 }],
      sample_coordinates: [[77.59, 12.97]],
    },
    { route_index: 0, geometry: routes[1].geometry, estimated_aqi_hours: 31 },
  ]);
  assert.deepEqual(
    withSampledForecast.map((route) => route.comparison.estimated_aqi_hours),
    [28.5, 31]
  );
  assert.deepEqual(
    withSampledForecast[0].comparison.journey_conditions,
    [{ predicted_us_aqi: 42 }]
  );

  const oneCoveredRoute = getRouteCards(routes, [
    { route_index: 0, geometry: routes[0].geometry, estimated_aqi_hours: 28.5 },
  ]);
  assert.deepEqual(oneCoveredRoute.map((route) => route.comparison), [null, null]);

  const comparisonWithoutGeometry = getRouteCards(routes, [
    { route_index: 0, estimated_aqi_hours: 28.5 },
    { route_index: 1, estimated_aqi_hours: 31 },
  ]);
  assert.deepEqual(
    comparisonWithoutGeometry.map((route) => route.comparison),
    [null, null]
  );
});

test("route AQI samples match only their route and preserve unavailable segments", () => {
  const geometry = [
    [77.59, 12.97],
    [77.6, 12.98],
    [77.61, 12.99],
    [77.62, 13],
  ];
  const [route] = getRouteCards(
    [{
      route_index: 0,
      distance_meters: 12000,
      duration_seconds: 1800,
      geometry,
    }],
    [],
    [{
      route_index: 0,
      geometry,
      samples: [
        {
          latitude: 12.97,
          longitude: 77.59,
          predicted_us_aqi: 42,
        },
        {
          latitude: 12.99,
          longitude: 77.61,
          predicted_us_aqi: null,
        },
        {
          latitude: 13,
          longitude: 77.62,
          predicted_us_aqi: 180,
        },
      ],
    }]
  );
  const segments = getRouteAqiSegments(route);

  assert.deepEqual(
    segments.map(({ aqi, category }) => [aqi, category?.key || null]),
    [[42, "good"], [null, null], [180, "unhealthy"]]
  );
});

test("route geometry validation rejects malformed or out-of-range points", () => {
  assert.equal(isValidRouteGeometry([[77.59, 12.97], [77.6, 12.98]]), true);
  assert.equal(isValidRouteGeometry([[77.59, 12.97]]), false);
  assert.equal(isValidRouteGeometry([[181, 12.97], [77.6, 12.98]]), false);
  assert.equal(isValidRouteGeometry([[77.59, Infinity], [77.6, 12.98]]), false);
});

test("route AQI segments use only complete provider samples and road geometry", () => {
  const route = {
    geometry: [
      [77.59, 12.97],
      [77.6, 12.98],
      [77.61, 12.99],
      [77.62, 13],
    ],
    comparison: {
      journey_conditions: [
        { predicted_us_aqi: 42, latitude: 12.97, longitude: 77.59 },
        { predicted_us_aqi: 120, latitude: 12.99, longitude: 77.61 },
        { predicted_us_aqi: 180, latitude: 13, longitude: 77.62 },
      ],
    },
  };

  const segments = getRouteAqiSegments(route);
  assert.deepEqual(segments.map(({ aqi, category }) => [aqi, category.key]), [
    [42, "good"],
    [120, "sensitive"],
    [180, "unhealthy"],
  ]);
  assert.deepEqual(
    segments.map((segment) => segment.geometry),
    [
      [[77.59, 12.97], [77.6, 12.98]],
      [[77.6, 12.98], [77.61, 12.99]],
      [[77.61, 12.99], [77.62, 13]],
    ]
  );
  assert.deepEqual(
    getRouteAqiSegments({
      ...route,
      comparison: {
        journey_conditions: [{ predicted_us_aqi: 42 }],
      },
    }),
    []
  );
});

test("timestamp formatting preserves provider-local timestamps and timezone", () => {
  assert.equal(
    formatReadingTimestamp("2026-12-04T08:00:00", "Asia/Kolkata"),
    "2026-12-04 08:00:00 (Asia/Kolkata)"
  );
  assert.equal(formatReadingTimestamp(null, "UTC"), "Time unavailable");
});
