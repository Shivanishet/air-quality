import { useEffect } from "react";
import {
  getCurrentAQI,
  getPersonalizedAlerts,
} from "../services/api";
import { useUserPreferences } from "../contexts/user-preferences-context";

const POLL_INTERVAL_MS = 15 * 60 * 1000;

function AQINotificationMonitor() {
  const {
    isAuthenticated,
    browserAlertsEnabled,
    alertsLoading,
    selectedLocation,
    airQualityLocationLoading,
    healthProfileLoading,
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
        airQualityLocationLoading ||
        healthProfileLoading ||
        !browserAlertsEnabled
      ) return;
      requestPending = true;

      try {
        const response = await getCurrentAQI(selectedLocation);
        if (!active) return;
        if (!Number.isFinite(Number(response.data?.us_aqi))) return;
        if (response.data?.data_status === "stale") return;

        const alertResponse = await getPersonalizedAlerts(
          response.data?.us_aqi,
          response.data?.pollutants || {}
        );
        if (!active) return;
        const alerts = alertResponse.data.alerts || [];
        const browserNotificationsAvailable =
          "Notification" in window &&
          Notification.permission === "granted";
        if (alerts.length > 0 && !browserNotificationsAvailable) {
          return;
        }

        const result = await checkPollutionAlertNotification(
          alerts.map((item) => item.id),
          selectedLocation,
          "browser"
        );
        if (!active || !result || alerts.length === 0) {
          return;
        }

        const title = "AIGuard air quality alert";
        const placeName = [
          selectedLocation.name,
          selectedLocation.admin1,
          selectedLocation.country,
        ].filter(Boolean).join(", ");
        const body = `${placeName}: ${alerts.map((item) => item.message).join(" ")}`;
        const signature = [
          selectedLocation.name,
          alerts.map((item) => item.id).sort().join("|"),
        ].join("|");
        if ("serviceWorker" in navigator) {
          const registration = await navigator.serviceWorker.ready;
          await registration.showNotification(title, {
            body,
            tag: `aiguard-${signature}`,
            data: { url: "/alerts" },
          });
        } else {
          const notification = new Notification(title, {
            body,
            tag: `aiguard-${signature}`,
          });
          notification.onclick = () => window.focus();
        }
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
    alertsLoading,
    airQualityLocationLoading,
    checkPollutionAlertNotification,
    healthProfileLoading,
    isAuthenticated,
    browserAlertsEnabled,
    selectedLocation,
  ]);

  return null;
}

export default AQINotificationMonitor;
