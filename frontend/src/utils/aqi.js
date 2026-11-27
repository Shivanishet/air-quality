export function getAqiMeta(aqi) {
  const value = Number(aqi);

  if (aqi == null || aqi === "" || !Number.isFinite(value)) {
    return {
      label: "Unavailable",
      color: "#64748B",
      background: "#F1F5F9",
      ring: "#CBD5E1",
    };
  }

  if (value <= 50) {
    return {
      label: "Good",
      color: "#15803D",
      background: "#DCFCE7",
      ring: "#16A34A",
    };
  }

  if (value <= 100) {
    return {
      label: "Moderate",
      color: "#A16207",
      background: "#FEF9C3",
      ring: "#EAB308",
    };
  }

  if (value <= 150) {
    return {
      label: "Unhealthy for Sensitive Groups",
      color: "#C2410C",
      background: "#FFEDD5",
      ring: "#EA580C",
    };
  }

  if (value <= 200) {
    return {
      label: "Unhealthy",
      color: "#B91C1C",
      background: "#FEE2E2",
      ring: "#DC2626",
    };
  }

  if (value <= 300) {
    return {
      label: "Very Unhealthy",
      color: "#6D28D9",
      background: "#EDE9FE",
      ring: "#7C3AED",
    };
  }

  return {
    label: "Hazardous",
    color: "#7F1D1D",
    background: "#FECACA",
    ring: "#991B1B",
  };
}

export function getForecastActivityGuidance(aqi) {
  const value = Number(aqi);

  if (!Number.isFinite(value)) {
    return "Forecast data is unavailable. Check again once predictions load.";
  }

  if (value <= 50) {
    return "Predicted conditions are good. Outdoor walking, running, and cycling are generally suitable.";
  }

  if (value <= 100) {
    return "Predicted air quality is moderate. Most people can continue usual outdoor activity; sensitive groups may want shorter sessions.";
  }

  if (value <= 150) {
    return "Unhealthy for sensitive groups is predicted. Consider lighter outdoor activity or indoor alternatives if you have respiratory sensitivity.";
  }

  if (value <= 200) {
    return "Unhealthy conditions are predicted. Reduce prolonged outdoor exertion and prefer indoor activity where possible.";
  }

  return "Very high pollution is predicted. Avoid outdoor exercise and follow official health guidance.";
}

export const POLLUTANT_ITEMS = [
  { key: "pm2_5", name: "Fine particulate matter (PM2.5)", unit: "µg/m³" },
  { key: "pm10", name: "Coarse particulate matter (PM10)", unit: "µg/m³" },
  { key: "carbon_monoxide", name: "Carbon monoxide", unit: "µg/m³" },
  { key: "nitrogen_dioxide", name: "Nitrogen dioxide", unit: "µg/m³" },
  { key: "sulphur_dioxide", name: "Sulphur dioxide", unit: "µg/m³" },
  { key: "ozone", name: "Ozone", unit: "µg/m³" },
];
