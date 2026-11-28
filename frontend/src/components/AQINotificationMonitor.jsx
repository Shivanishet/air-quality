import { useEffect } from "react";
import { getCurrentAQI } from "../services/api";
import { useUserPreferences } from "../contexts/user-preferences-context";

const POLL_INTERVAL_MS = 15 * 60 * 1000;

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
      id: `aqi-${level.replace(/\s+/g, "-")}`,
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
  const {
    isAuthenticated,
    alertsEnabled,
    alertsLoading,
    checkPollutionAlertNotification,
  } = useUserPreferences();

  useEffect(() => {
    let active = true;
    let requestPending = false;

    const checkAirQuality = async () => {
      if (
        requestPending ||
        !active ||
        !isAuthenticated ||
        alertsLoading ||
        !alertsEnabled
      ) return;
      requestPending = true;

      try {
        const response = await getCurrentAQI();
        if (!active) return;

        const alerts = getActiveAlerts(response.data);
        const browserNotificationsAvailable =
          "Notification" in window &&
          Notification.permission === "granted";
        if (alerts.length > 0 && !browserNotificationsAvailable) {
          return;
        }

        const result = await checkPollutionAlertNotification(
          alerts.map((item) => item.id)
        );
        if (!active || !result || alerts.length === 0) {
          return;
        }

        const signature = alerts.map((item) => item.id).sort().join("|");
        const notification = new Notification("AIGuard air quality alert", {
          body: alerts.map((item) => item.message).join(" "),
          tag: `aiguard-${signature}`,
        });
        notification.onclick = () => window.focus();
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
  }, [
    alertsEnabled,
    alertsLoading,
    checkPollutionAlertNotification,
    isAuthenticated,
  ]);

  return null;
}

export default AQINotificationMonitor;
