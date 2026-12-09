
import { useEffect, useState } from "react";
import { Bell, Mail, Monitor } from "lucide-react";
import { useUserPreferences } from "../../contexts/user-preferences-context";
import NotificationToggle from "./NotificationToggle";

const THRESHOLD_LABELS = {
  aqi: "AQI",
  pm2_5: "PM2.5",
  pm10: "PM10",
  carbon_monoxide: "Carbon monoxide",
  nitrogen_dioxide: "Nitrogen dioxide",
  sulphur_dioxide: "Sulphur dioxide",
  ozone: "Ozone",
};

const DEFAULT_PREFERENCES = {
  aqi: { enabled: true, threshold: 100 },
  pollutants: {
    pm2_5: { enabled: true, threshold: 15 },
    pm10: { enabled: true, threshold: 45 },
    carbon_monoxide: { enabled: true, threshold: 4000 },
    nitrogen_dioxide: { enabled: true, threshold: 25 },
    sulphur_dioxide: { enabled: true, threshold: 40 },
    ozone: { enabled: true, threshold: 100 },
  },
};

function getPermission() {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return Notification.permission;
}

export default function NotificationPreferencesControl() {
  const {
    alertsEnabled,
    alertsEnabledConfigured,
    alertsLoading,
    browserAlertsEnabled,
    browserAlertsEnabledConfigured,
    emailAlertsEnabled,
    emailAlertsEnabledConfigured,
    emailVerified,
    emailAlertStatus,
    emailDeliveryConfigured,
    aqiReportEmailsEnabled,
    aqiReportEmailsEnabledConfigured,
    emailAlertPreferences,
    emailAlertPreferencesConfigured,
    monitoringLocation,
    emailAlertLocation,
    selectedLocation,
    workerStatus,
    alertsError,
    savePollutionAlertsEnabled,
    savePollutionBrowserAlertsEnabled,
    savePollutionEmailAlertSettings,
    saveAqiReportEmailSettings,
  } = useUserPreferences();

  const [permission, setPermission] = useState(getPermission);
  const [saving, setSaving] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const sync = () => setPermission(getPermission());

    window.addEventListener("focus", sync);
    return () => window.removeEventListener("focus", sync);
  }, []);

  const save = async (patch, channel) => {
    setSaving(channel);
    setMessage("");

    try {
      if (channel === "in-app") {
        await savePollutionAlertsEnabled(patch.value);
      } else if (channel === "browser") {
        await savePollutionBrowserAlertsEnabled(patch.browser);
      } else if (channel === "aqi-report") {
        await saveAqiReportEmailSettings(patch.value);
      } else {
        await savePollutionEmailAlertSettings({
          enabled: patch.value,
          email_alert_preferences:
            emailAlertPreferences || DEFAULT_PREFERENCES,
          location: patch.value
            ? monitoringLocation || emailAlertLocation || selectedLocation
            : null,
        });
      }

      setMessage(
        `${channel === "browser"
          ? "Browser"
          : channel === "email"
            ? "Pollution alert email"
            : channel === "aqi-report"
              ? "Three-hour AQI report email"
              : "In-app"} preference saved.`
      );

      return true;
    } catch (error) {
      setMessage(
        error.response?.data?.error ||
          error.message ||
          "Could not save notification preference."
      );
      return false;
    } finally {
      setSaving("");
    }
  };

  const enableBrowser = async () => {
    if (!("Notification" in window)) return;

    setSaving("browser");

    try {
      const result = await Notification.requestPermission();
      setPermission(result);

      if (result === "granted") {
        if ("serviceWorker" in navigator) {
          await navigator.serviceWorker.register("/sw.js");
        }

        await save({ browser: true }, "browser");
      } else {
        setMessage(
          result === "denied"
            ? "Notifications are blocked. Allow them in the browser site settings."
            : "Browser notification permission was not granted."
        );
      }
    } catch (error) {
      setMessage(
        error.message || "Could not enable browser notifications."
      );
    } finally {
      setSaving("");
    }
  };

  if (alertsLoading) {
    return (
      <p role="status">
        Loading saved notification preferences...
      </p>
    );
  }

  if (alertsError) {
    return (
      <p className="notification-inline-message" role="alert">
        {alertsError} Refresh the page to retry loading these settings.
      </p>
    );
  }

  const emailDeliveryReady =
    emailDeliveryConfigured &&
    emailVerified &&
    emailAlertStatus === "enabled" &&
    workerStatus?.status === "active";

  return (
    <div className="notification-preferences-control">
      {[
        {
          key: "in-app",
          title: "In-app notifications",
          detail: "Pollution threshold alerts in AIGuard.",
          icon: Bell,
          enabled: alertsEnabled,
          configured: alertsEnabledConfigured,
        },
        {
          key: "email",
          title: "Pollution alert emails",
          detail: !emailVerified
            ? "Email notifications are disabled until your account email is verified."
            : !emailDeliveryConfigured
              ? "Resend delivery is not configured on the backend."
              : workerStatus?.status !== "active"
                ? "Preference is saved; email delivery worker is not reporting active."
                : emailAlertStatus === "enabled"
                  ? "Resend delivery is configured for pollution threshold alerts."
                  : "Email delivery status is not currently available.",
          icon: Mail,
          enabled: emailAlertsEnabled,
          configured: emailAlertsEnabledConfigured,
        },
        {
          key: "aqi-report",
          title: "Three-hour AQI report emails",
          detail: !emailVerified
            ? "AQI report emails are disabled until your account email is verified."
            : "Automatic location-specific AQI report every three hours.",
          icon: Mail,
          enabled: aqiReportEmailsEnabled,
          configured: aqiReportEmailsEnabledConfigured,
        },
        {
          key: "browser",
          title: "Browser notifications",
          detail:
            permission === "unsupported"
              ? "Not supported by this browser."
              : permission === "denied"
                ? "Blocked by browser site settings."
                : permission !== "granted"
                  ? "Requires browser permission; works while AIGuard is open."
                  : "Browser alerts work while AIGuard is open.",
          icon: Monitor,
          enabled: browserAlertsEnabled,
          configured: browserAlertsEnabledConfigured,
        },
      ].map(({ key, title, detail, icon: Icon, enabled, configured }) => {
        const effectiveEnabled =
          (key === "email" || key === "aqi-report") && !emailVerified
            ? false
            : enabled;

        const status = !configured
          ? "Not provided"
          : key === "email"
            ? !effectiveEnabled
              ? !emailVerified
                ? "OFF · verification required"
                : "OFF"
              : emailDeliveryReady
                ? "ON · delivery ready"
                : "ON · delivery paused"
            : key === "aqi-report"
              ? !effectiveEnabled
                ? !emailVerified
                  ? "OFF · verification required"
                  : "OFF"
                : emailDeliveryConfigured
                  ? "ON"
                  : "ON · delivery paused"
              : key === "browser"
                ? !enabled
                  ? "OFF"
                  : permission === "granted"
                    ? "ON · permission granted"
                    : permission === "denied"
                      ? "ON · blocked by browser"
                      : permission === "unsupported"
                        ? "ON · unsupported here"
                        : "ON · permission required"
                : enabled
                  ? "ON"
                  : "OFF";

        const channelDetail =
          key === "email"
            ? !configured
              ? "No saved preference yet."
              : !emailVerified
                ? "Email notifications are disabled until your account email is verified."
                : !enabled
                  ? "Email delivery is off."
                  : !emailDeliveryConfigured
                    ? "Resend credentials or sender configuration are unavailable."
                    : emailAlertStatus === "location_required"
                      ? "Delivery is paused until a monitoring location is selected."
                      : workerStatus?.status !== "active"
                        ? "The email delivery worker is not reporting active."
                        : "Resend is configured for pollution threshold alerts."
            : key === "aqi-report"
              ? !configured
                ? "No saved preference yet."
                : !emailVerified
                  ? "AQI report emails are disabled until your account email is verified."
                  : !enabled
                    ? "Three-hour AQI report delivery is off."
                    : !emailDeliveryConfigured
                      ? "Resend credentials or sender configuration are unavailable."
                      : "A location-specific US AQI report is sent every three hours."
              : key === "browser"
                ? permission === "unsupported"
                  ? "Not supported by this browser."
                  : permission === "denied"
                    ? "Blocked by browser site settings."
                    : permission !== "granted"
                      ? "Requires browser permission; works while AIGuard is open."
                      : "Browser alerts work while AIGuard is open."
                : detail;

        return (
          <div className="notification-channel-row" key={key}>
            <span className="notification-status-icon">
              <Icon size={16} />
            </span>

            <div>
              <strong>{title}</strong>
              <small>{status}</small>
              <small className="notification-channel-detail">
                {channelDetail}
              </small>
            </div>

            <NotificationToggle
              checked={
                configured &&
                enabled &&
                ((key !== "email" && key !== "aqi-report") || emailVerified)
              }
              ariaLabel={`${title} preference`}
              disabled={
                Boolean(saving) ||
                ((key === "email" || key === "aqi-report") &&
                  !emailVerified) ||
                (key === "browser" &&
                  permission === "unsupported" &&
                  !enabled)
              }
              onChange={(checked) =>
                key === "browser"
                  ? checked
                    ? enableBrowser()
                    : save({ browser: false }, "browser")
                  : save({ value: checked }, key)
              }
            />
          </div>
        );
      })}

      <details className="notification-saved-thresholds">
        <summary>Saved alert preferences</summary>

        {emailAlertPreferencesConfigured && emailAlertPreferences ? (
          <div className="notification-saved-threshold-list">
            {Object.entries(emailAlertPreferences).flatMap(
              ([group, settings]) => {
                if (!settings || typeof settings !== "object") return [];

                const rows =
                  group === "pollutants"
                    ? Object.entries(settings).map(
                        ([pollutant, preference]) => [
                          pollutant,
                          preference,
                        ]
                      )
                    : [[group, settings]];

                return rows.map(([name, preference]) => {
                  const enabled = preference?.enabled;
                  const statusLabel =
                    enabled === true
                      ? "Enabled"
                      : enabled === false
                        ? "Disabled"
                        : "Not provided";

                  return (
                    <div
                      className="notification-saved-threshold-row"
                      key={name}
                    >
                      <span>
                        {THRESHOLD_LABELS[name] ||
                          name.replace(/_/g, " ")}
                      </span>

                      <span
                        className={`notification-threshold-status ${
                          enabled === true
                            ? "is-enabled"
                            : enabled === false
                              ? "is-disabled"
                              : "is-unset"
                        }`}
                        role="img"
                        aria-label={statusLabel}
                        title={statusLabel}
                      />

                      {preference?.threshold !== undefined &&
                        preference.threshold !== null && (
                          <small>
                            Threshold · {preference.threshold}
                          </small>
                        )}
                    </div>
                  );
                });
              }
            )}
          </div>
        ) : (
          <p>Not provided</p>
        )}
      </details>

      {message && (
        <p className="notification-inline-message" role="status">
          {message}
        </p>
      )}
    </div>
  );
}
