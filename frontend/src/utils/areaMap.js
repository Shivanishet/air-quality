export const AQI_CATEGORIES = [
  { key: "good", label: "Good", minimum: 0, maximum: 50, color: "#00e400" },
  { key: "moderate", label: "Moderate", minimum: 51, maximum: 100, color: "#ffff00" },
  {
    key: "sensitive",
    label: "Unhealthy for Sensitive Groups",
    minimum: 101,
    maximum: 150,
    color: "#ff7e00",
  },
  { key: "unhealthy", label: "Unhealthy", minimum: 151, maximum: 200, color: "#ff0000" },
  {
    key: "very-unhealthy",
    label: "Very Unhealthy",
    minimum: 201,
    maximum: 300,
    color: "#8f3f97",
  },
  { key: "hazardous", label: "Hazardous", minimum: 301, maximum: 500, color: "#7e0023" },
];

export function getAqiCategory(value) {
  if (
    value === null ||
    value === undefined ||
    (typeof value === "string" && !value.trim())
  ) {
    return null;
  }

  const aqi = Number(value);
  if (!Number.isFinite(aqi) || aqi < 0) return null;
  return AQI_CATEGORIES.find((category) => aqi <= category.maximum) || null;
}

function geometriesMatch(left, right) {
  return (
    Array.isArray(left) &&
    Array.isArray(right) &&
    left.length === right.length &&
    left.every(
      (point, index) =>
        Array.isArray(point) &&
        Array.isArray(right[index]) &&
        point.length >= 2 &&
        right[index].length >= 2 &&
        typeof point[0] === "number" &&
        typeof point[1] === "number" &&
        typeof right[index][0] === "number" &&
        typeof right[index][1] === "number" &&
        point[0] === right[index][0] &&
        point[1] === right[index][1]
    )
  );
}

export function isValidRouteGeometry(geometry) {
  return (
    Array.isArray(geometry) &&
    geometry.length > 1 &&
    geometry.every(
      (point) =>
        Array.isArray(point) &&
        point.length >= 2 &&
        typeof point[0] === "number" &&
        Number.isFinite(point[0]) &&
        point[0] >= -180 &&
        point[0] <= 180 &&
        typeof point[1] === "number" &&
        Number.isFinite(point[1]) &&
        point[1] >= -90 &&
        point[1] <= 90
    )
  );
}

export function getRouteCards(
  routes,
  routeComparisons = [],
  routeAqiSamples = []
) {
  const cards = routes
    .map((route, routeIndex) => ({
      ...route,
      route_index: Number.isInteger(route.route_index)
        ? route.route_index
        : routeIndex,
    }))
    .filter((route) =>
      isValidRouteGeometry(route.geometry) &&
      Number.isFinite(route.distance_meters) &&
      route.distance_meters > 0 &&
      Number.isFinite(route.duration_seconds) &&
      route.duration_seconds > 0
    );

  const samplesByRoute = new Map(
    routeAqiSamples
      .filter(
        (item) =>
          Number.isInteger(item.route_index) &&
          isValidRouteGeometry(item.geometry) &&
          Array.isArray(item.samples)
      )
      .map((item) => [item.route_index, item])
  );
  const comparisons = cards
    .map((route) => {
      const comparison = routeComparisons.find(
        (item) =>
          geometriesMatch(item.geometry, route.geometry) &&
          Number.isFinite(item.estimated_aqi_hours) &&
          item.estimated_aqi_hours >= 0
      );
      return comparison
        ? {
            routeIndex: route.route_index,
            comparison: {
              ...comparison,
              journey_conditions: Array.isArray(comparison.journey_conditions)
                ? comparison.journey_conditions
                : [],
              sample_coordinates: Array.isArray(comparison.sample_coordinates)
                ? comparison.sample_coordinates
                : [],
            },
          }
        : null;
    })
    .filter(Boolean);

  const comparisonSupported = comparisons.length > 1;
  const comparisonByRoute = new Map(
    comparisonSupported
      ? comparisons.map(({ routeIndex, comparison }) => [routeIndex, comparison])
      : []
  );

  return cards.map((route) => ({
    ...route,
    comparison: comparisonByRoute.get(route.route_index) || null,
    aqiSamples:
      geometriesMatch(
        samplesByRoute.get(route.route_index)?.geometry,
        route.geometry
      )
        ? samplesByRoute.get(route.route_index).samples
        : [],
  }));
}

export function getRouteAqiSegments(route) {
  const geometry = route?.geometry;
  const samples =
    route?.aqiSamples?.length
      ? route.aqiSamples
      : route?.comparison?.journey_conditions;
  if (
    !isValidRouteGeometry(geometry) ||
    !Array.isArray(samples) ||
    samples.length === 0 ||
    geometry.length < samples.length + 1 ||
    samples.some(
      (sample) =>
        !Number.isFinite(sample?.latitude) ||
        !Number.isFinite(sample?.longitude)
    )
  ) {
    return [];
  }

  const sampleIndexes = samples.map((sample) => {
    let nearestIndex = 0;
    let nearestDistance = Number.POSITIVE_INFINITY;
    geometry.forEach(([longitude, latitude], index) => {
      const distance =
        (longitude - sample.longitude) ** 2 +
        (latitude - sample.latitude) ** 2;
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestIndex = index;
      }
    });
    return nearestIndex;
  });
  if (sampleIndexes.some((index, position) =>
    position > 0 && index < sampleIndexes[position - 1]
  )) {
    return [];
  }

  const boundaries = [0];
  for (let index = 0; index < sampleIndexes.length - 1; index += 1) {
    boundaries.push(
      Math.floor((sampleIndexes[index] + sampleIndexes[index + 1]) / 2)
    );
  }
  boundaries.push(geometry.length - 1);

  return samples.map((sample, index) => {
    const startIndex = boundaries[index];
    const endIndex = boundaries[index + 1];
    const hasAqi =
      sample.predicted_us_aqi !== null &&
      sample.predicted_us_aqi !== undefined &&
      !(typeof sample.predicted_us_aqi === "string" &&
        !sample.predicted_us_aqi.trim());
    const aqi = hasAqi ? Number(sample.predicted_us_aqi) : null;
    return {
      geometry: geometry.slice(startIndex, endIndex + 1),
      aqi: aqi !== null && Number.isFinite(aqi) && aqi >= 0 ? aqi : null,
      category: getAqiCategory(sample.predicted_us_aqi),
      sample,
    };
  });
}

export function hasAqiValue(reading) {
  return getAqiCategory(reading?.us_aqi) !== null;
}

export function formatReadingTimestamp(timestamp, timezone) {
  if (typeof timestamp !== "string" || !timestamp.trim()) {
    return "Time unavailable";
  }

  const timestampHasZone = /(?:Z|[+-]\d{2}:\d{2})$/i.test(timestamp);
  if (!timestampHasZone) {
    return `${timestamp.replace("T", " ")}${timezone ? ` (${timezone})` : ""}`;
  }

  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "Time unavailable";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      ...(timezone ? { timeZone: timezone } : {}),
    }).format(date);
  } catch {
    return date.toLocaleString("en-IN");
  }
}
