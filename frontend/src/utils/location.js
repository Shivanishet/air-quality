export const DEFAULT_AIR_QUALITY_LOCATION = Object.freeze({
  name: "Bengaluru",
  admin1: "Karnataka",
  country: "India",
  latitude: 12.9716,
  longitude: 77.5946,
  timezone: "Asia/Kolkata",
  source: "fallback",
});

export function selectedLocationStorageKey(accountId) {
  return `aiguard:selected-air-quality-location:${accountId || "anonymous"}`;
}

function hasCoordinate(value, minimum, maximum) {
  if (
    value === null ||
    value === undefined ||
    typeof value === "boolean" ||
    String(value).trim() === ""
  ) {
    return false;
  }
  const coordinate = Number(value);
  return Number.isFinite(coordinate) &&
    coordinate >= minimum &&
    coordinate <= maximum;
}

export function isValidLocation(location) {
  return Boolean(
    location &&
      typeof location.name === "string" &&
      location.name.trim() &&
      hasCoordinate(location.latitude, -90, 90) &&
      hasCoordinate(location.longitude, -180, 180)
  );
}

export function normalizeSelectedLocation(location, selectionType) {
  if (!isValidLocation(location)) {
    throw new TypeError("A valid selected location is required.");
  }
  const type = selectionType ||
    location.selectionType ||
    (location.source === "device" ? "gps" : "manual");
  if (!["gps", "manual"].includes(type)) {
    throw new TypeError("Location selection type must be GPS or manual.");
  }
  return {
    name: location.name.trim(),
    admin1: location.admin1 || "",
    country: location.country || "",
    latitude: Number(location.latitude),
    longitude: Number(location.longitude),
    timezone: location.timezone || "auto",
    source: type === "gps" ? "device" : "manual",
    selectionType: type,
    locationMode: type === "gps" ? "current" : "manual",
    updatedAt: new Date().toISOString(),
  };
}

export function parseStoredSelectedLocation(value) {
  if (typeof value !== "string" || !value) return null;
  try {
    const stored = JSON.parse(value);
    if (
      !isValidLocation(stored) ||
      !["gps", "manual"].includes(stored.selectionType)
    ) {
      return null;
    }
    const normalized = normalizeSelectedLocation(
      stored,
      stored.selectionType
    );
    return {
      ...normalized,
      updatedAt:
        typeof stored.updatedAt === "string"
          ? stored.updatedAt
          : normalized.updatedAt,
    };
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return null;
  }
}

export function resolveAirQualityLocation(savedLocation, profileLocation) {
  if (isValidLocation(savedLocation)) return savedLocation;
  if (isValidLocation(profileLocation)) {
    return { ...profileLocation, source: "profile" };
  }
  return DEFAULT_AIR_QUALITY_LOCATION;
}

export function createLocationFromCity(city) {
  if (!isValidLocation(city)) {
    throw new TypeError("Select a search result with valid coordinates.");
  }
  const placeName = city.name.trim();
  const contextualNames = [
    placeName,
    city.locality,
    city.district,
    city.city,
  ].filter((value) => typeof value === "string" && value.trim());
  const locationName = [...new Set(contextualNames.map((value) => value.trim()))]
    .join(", ");
  return {
    name: locationName,
    admin1: city.admin1 || "",
    country: city.country || "",
    latitude: Number(city.latitude),
    longitude: Number(city.longitude),
    timezone: city.timezone || "auto",
    source: "manual",
    locationMode: "manual",
  };
}

export function getCurrentBrowserPosition(
  geolocation,
  { maximumAge = 300000 } = {}
) {
  if (!geolocation?.getCurrentPosition) {
    return Promise.reject(
      new Error("Location services are unavailable in this browser.")
    );
  }

  return new Promise((resolve, reject) => {
    geolocation.getCurrentPosition(
      ({ coords }) => {
        if (
          !Number.isFinite(coords?.latitude) ||
          !Number.isFinite(coords?.longitude)
        ) {
          reject(new Error("Your browser did not return valid coordinates."));
          return;
        }
        resolve({
          latitude: coords.latitude,
          longitude: coords.longitude,
        });
      },
      (error) => {
        if (error?.code === 1) {
          reject(
            new Error(
              "Location permission was denied. Allow location access in your browser settings or search for a place."
            )
          );
          return;
        }
        if (error?.code === 2) {
          reject(
            new Error(
              "Your current location is unavailable. Search for a place instead."
            )
          );
          return;
        }
        if (error?.code === 3) {
          reject(
            new Error(
              "Location lookup timed out. Try again or search for a place."
            )
          );
          return;
        }
        reject(
          new Error("Could not determine your location. Search for a place instead.")
        );
      },
      { enableHighAccuracy: false, timeout: 12000, maximumAge }
    );
  });
}

export function buildLocationContext(location, current) {
  if (!location) return "";
  const place = [location.name, location.admin1, location.country]
    .filter(Boolean)
    .join(", ");
  const lines = [`Selected air-quality area: ${place}.`];
  if (!current) {
    lines.push("Current AQI readings are unavailable and are not included.");
  } else if (
    current.data_status !== undefined &&
    current.data_status !== "current"
  ) {
    lines.push(
      "The latest AQI readings are outdated, so they are not included."
    );
  } else if (
    current.us_aqi != null &&
    Number.isFinite(Number(current.us_aqi))
  ) {
    lines.push(
      `Latest Open-Meteo grid-cell AQI estimate: ${current.us_aqi} (${current.category || "category unavailable"}), updated ${current.timestamp || "time unavailable"}.`
    );
    if (current.pollutants && typeof current.pollutants === "object") {
      const pollutants = Object.entries(current.pollutants)
        .filter(([, value]) => value != null && Number.isFinite(Number(value)))
        .map(([key, value]) => `${key}: ${value}`)
        .join(", ");
      if (pollutants) lines.push(`Pollutant estimates: ${pollutants}.`);
    }
    lines.push(
      "These are regional model estimates, not monitoring-station measurements."
    );
  }
  return lines.join("\n");
}
