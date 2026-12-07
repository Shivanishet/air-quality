export const POLLUTANT_PROFILES = {
  pm2_5: {
    name: "PM2.5",
    fullName: "Fine particulate matter",
    unit: "µg/m³",
  },
  pm10: {
    name: "PM10",
    fullName: "Coarse particulate matter",
    unit: "µg/m³",
  },
  nitrogen_dioxide: {
    name: "NO₂",
    fullName: "Nitrogen dioxide",
    unit: "µg/m³",
  },
  sulphur_dioxide: {
    name: "SO₂",
    fullName: "Sulphur dioxide",
    unit: "µg/m³",
  },
  carbon_monoxide: {
    name: "CO",
    fullName: "Carbon monoxide",
    unit: "µg/m³",
  },
  ozone: {
    name: "O₃",
    fullName: "Ground-level ozone",
    unit: "µg/m³",
  },
};

export function getSeverityMeta(level) {
  const normalized = String(level || "").toLowerCase();
  if (normalized === "low") {
    return { color: "#15803D", background: "#DCFCE7", progress: 25 };
  }
  if (normalized === "moderate") {
    return { color: "#A16207", background: "#FEF9C3", progress: 50 };
  }
  if (normalized === "high") {
    return { color: "#C2410C", background: "#FFEDD5", progress: 75 };
  }
  if (normalized === "very high") {
    return { color: "#B91C1C", background: "#FEE2E2", progress: 100 };
  }
  return { color: "#64748B", background: "#F1F5F9", progress: 0 };
}

export function formatMeasuredValue(value) {
  if (value == null || value === "") return "--";
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric.toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  }) : "--";
}
