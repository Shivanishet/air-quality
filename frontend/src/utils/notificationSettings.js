const POLLUTANT_KEYS = [
  "pm2_5",
  "pm10",
  "carbon_monoxide",
  "nitrogen_dioxide",
  "sulphur_dioxide",
  "ozone",
];

function normalizeThreshold(value) {
  if (typeof value === "string" && value.trim() === "") return value;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : value;
}

function normalizeCoordinate(value) {
  if (typeof value === "string" && value.trim() === "") return value;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Number(numeric.toFixed(6)) : value ?? null;
}

function normalizeSettings(settings) {
  const preferences = settings.preferences || {};
  const location = settings.location;

  return {
    alertsEnabled: settings.alertsEnabled === true,
    enabled: settings.enabled === true,
    preferences: {
      aqi: {
        enabled: preferences.aqi?.enabled === true,
        threshold: normalizeThreshold(preferences.aqi?.threshold),
      },
      pollutants: Object.fromEntries(
        POLLUTANT_KEYS.map((key) => [
          key,
          {
            enabled: preferences.pollutants?.[key]?.enabled === true,
            threshold: normalizeThreshold(
              preferences.pollutants?.[key]?.threshold
            ),
          },
        ])
      ),
    },
    location: location
      ? {
          name: location.name || "",
          country: location.country || "",
          admin1: location.admin1 || "",
          latitude: normalizeCoordinate(location.latitude),
          longitude: normalizeCoordinate(location.longitude),
          timezone: location.timezone || "",
        }
      : null,
  };
}

export function areEmailAlertSettingsEqual(left, right) {
  return JSON.stringify(normalizeSettings(left)) ===
    JSON.stringify(normalizeSettings(right));
}
