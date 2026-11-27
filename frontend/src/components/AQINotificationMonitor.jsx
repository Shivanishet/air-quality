import { useEffect } from "react";
import { getCurrentAQI } from "../services/api";

const POLL_INTERVAL_MS = 15 * 60 * 1000;
const NOTIFIED_SIGNATURE_KEY = "aiguardLastNotifiedSignature";

const POLLUTANT_THRESHOLDS = [
  { key: "pm2_5", name: "Fine particles (PM2.5)", threshold: 15 },
  { key: "pm10", name: "Coarse particles (PM10)", threshold: 45 },
  { key: "carbon_monoxide", name: "Carbon monoxide", threshold: 4000 },
  { key: "nitrogen_dioxide", name: "Nitrogen dioxide", threshold: 25 },
  { key: "sulphur_dioxide", name: "Sulphur dioxide", threshold: 40 },
  { key: "ozone", name: "Ozone", threshold: 100 },
];

function getActiveAlerts(data) {
  const alerts = [];
  const aqi = Number(data?.us_aqi);

  if (Number.isFinite(aqi) && aqi > 100) {
    const level =
      aqi > 300
        ? "hazardous"
        : aqi > 200
          ? "very unhealthy"
          : aqi > 150
            ? "unhealthy"
            : "unhealthy for sensitive groups";
    alerts.push({
      id: `aqi-${level}`,
      message: `AQI is ${aqi.toFixed(0)} (${level}).`,
    });
  }

  POLLUTANT_THRESHOLDS.forEach(({ key, name, threshold }) => {
    const value = Number(data?.pollutants?.[key]);
    if (Number.isFinite(value) && value > threshold) {
      alerts.push({ id: `pollutant-${key}`, message: `${name} is elevated.` });
    }
  });

  return alerts;
}

function AQINotificationMonitor() {
  useEffect(() => {
    let active = true;
    let requestPending = false;

    const checkAirQuality = async () => {
      if (requestPending || !active) return;
      requestPending = true;

      try {
        const response = await getCurrentAQI();
        if (!active) return;

        const alerts = getActiveAlerts(response.data);
        const signature = alerts.map((item) => item.id).sort().join("|");
        if (!signature) {
          localStorage.removeItem(NOTIFIED_SIGNATURE_KEY);
          return;
        }

        if (
          !("Notification" in window) ||
          Notification.permission !== "granted" ||
          localStorage.getItem(NOTIFIED_SIGNATURE_KEY) === signature
        ) {
          return;
        }

        const notification = new Notification("AIGuard air quality alert", {
          body: alerts.map((item) => item.message).join(" "),
          tag: `aiguard-${signature}`,
        });
        notification.onclick = () => window.focus();
        localStorage.setItem(NOTIFIED_SIGNATURE_KEY, signature);
      } catch (error) {
        console.error("Could not check air quality notifications:", error);
      } finally {
        requestPending = false;
      }
    };

    checkAirQuality();
    const interval = window.setInterval(checkAirQuality, POLL_INTERVAL_MS);
    const checkWhenVisible = () => {
      if (document.visibilityState === "visible") checkAirQuality();
    };
    window.addEventListener("focus", checkWhenVisible);
    document.addEventListener("visibilitychange", checkWhenVisible);

    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", checkWhenVisible);
      document.removeEventListener("visibilitychange", checkWhenVisible);
    };
  }, []);

  return null;
}

export default AQINotificationMonitor;
