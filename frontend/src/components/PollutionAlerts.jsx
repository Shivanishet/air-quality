
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ShieldCheck,
  Clock,
  Mail,
  Trash2,
  X,
  Check,
  CheckCheck,
  MapPin,
  Activity,
  RefreshCw,
  Send,
  Bell,
} from "lucide-react";
import { useUserPreferences } from "../contexts/user-preferences-context";
import { getPersonalizedAlerts } from "../services/api";
import { areEmailAlertSettingsEqual } from "../utils/notificationSettings";
import NotificationToggle from "./ui/NotificationToggle";

const EMPTY_POLLUTANTS = Object.freeze({});
const DEFAULT_EMAIL_ALERT_PREFERENCES = {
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
const POLLUTANT_LABELS = {
  pm2_5: "PM2.5 (µg/m³)",
  pm10: "PM10 (µg/m³)",
  carbon_monoxide: "Carbon monoxide (µg/m³)",
  nitrogen_dioxide: "Nitrogen dioxide (µg/m³)",
  sulphur_dioxide: "Sulphur dioxide (µg/m³)",
  ozone: "Ozone (µg/m³)",
};

function getDefaultEmailPreferences(preferences) {
  return {
    aqi: { ...DEFAULT_EMAIL_ALERT_PREFERENCES.aqi, ...preferences?.aqi },
    pollutants: Object.fromEntries(
      Object.entries(DEFAULT_EMAIL_ALERT_PREFERENCES.pollutants).map(
        ([key, defaults]) => [
          key,
          { ...defaults, ...preferences?.pollutants?.[key] },
        ]
      )
    ),
  };
}

function getAQIAlert(aqi) {
  if (aqi == null || !Number.isFinite(Number(aqi))) {
    return {
      level: "unavailable",
      title: "AQI data unavailable",
      message: "Refresh the dashboard to retrieve current air quality.",
      advice: "Check again when live AQI data is available.",
    };
  }

  const value = Number(aqi);

  if (value <= 50) {
    return {
      level: "good",
      title: "Air quality is good",
      message: "Air quality is satisfactory for outdoor activities.",
      advice: "Enjoy your usual outdoor activities.",
    };
  }

  if (value <= 100) {
    return {
      level: "moderate",
      title: "Moderate pollution level",
      message: "Air quality is acceptable for most people.",
      advice: "Sensitive individuals should consider reducing prolonged outdoor exertion.",
    };
  }

  if (value <= 150) {
    return {
      level: "sensitive",
      title: "Unhealthy for sensitive groups",
      message: "Sensitive individuals may experience health effects.",
      advice: "Sensitive groups should reduce prolonged outdoor exertion.",
    };
  }

  if (value <= 200) {
    return {
      level: "unhealthy",
      title: "Unhealthy air quality",
      message: "Everyone may begin experiencing health effects.",
      advice: "Reduce prolonged outdoor exertion.",
    };
  }

  if (value <= 300) {
    return {
      level: "very-unhealthy",
      title: "Very unhealthy air quality",
      message: "Health alert: risk of health effects is increased.",
      advice: "Avoid prolonged outdoor activities.",
    };
  }

  return {
    level: "hazardous",
    title: "Hazardous air quality",
    message: "Health warning: everyone may experience serious health effects.",
    advice: "Avoid outdoor activities and follow official health guidance.",
  };
}

function PollutionAlerts({ aqi, category, pollutants = EMPTY_POLLUTANTS }) {
  const {
    isAuthenticated,
    accountId,
    selectedLocation,
    selectedLocationSource,
    alertsEnabled,
    alertHistory: history,
    notifications,
    unreadNotificationCount,
    notificationsRefreshing,
    notificationsError,
    emailAlertsEnabled,
    emailAlertPreferences,
    emailAlertLocation,
    monitoringLocation,
    registeredEmail,
    emailVerified,
    emailDeliveryStatus,
    alertsLoading,
    alertsError,
    savePollutionNotificationSettings,
    markPollutionNotificationRead,
    markAllPollutionNotificationsRead,
    deletePollutionNotification,
    sendPollutionAlertTestEmail,
    refreshPollutionNotifications,
    recordPollutionAlertEvent,
    deletePollutionAlertHistoryEntry,
    clearPollutionAlertHistory,
  } = useUserPreferences();
  const [actionError, setActionError] = useState(null);
  const [emailSettingsDraft, setEmailSettingsDraft] = useState(null);
  const [emailSettingsSaving, setEmailSettingsSaving] = useState(false);
  const [emailSettingsSaveState, setEmailSettingsSaveState] = useState({
    accountId: null,
    status: "idle",
  });
  const [emailSettingsSaveError, setEmailSettingsSaveError] = useState({
    accountId: null,
    message: "",
  });
  const [testEmailSending, setTestEmailSending] = useState(false);
  const [testEmailMessage, setTestEmailMessage] = useState("");
  const [testEmailError, setTestEmailError] = useState(false);
  const emailSettingsSaveInFlight = useRef(false);
  const testEmailInFlight = useRef(false);
  const [alertState, setAlertState] = useState({
    requestKey: "",
    result: null,
    error: "",
  });
  const currentActionError =
    actionError?.accountId === accountId ? actionError.message : "";
  const currentEmailSettingsSaveState =
    emailSettingsSaveState.accountId === accountId
      ? emailSettingsSaveState.status
      : "idle";
  const currentEmailSettingsSaveError =
    emailSettingsSaveError.accountId === accountId
      ? emailSettingsSaveError.message
      : "";
  const savedEmailSettings = {
    alertsEnabled,
    enabled: emailAlertsEnabled,
    preferences: getDefaultEmailPreferences(emailAlertPreferences),
    location: monitoringLocation || emailAlertLocation || selectedLocation,
  };
  const emailDraft = emailSettingsDraft?.accountId === accountId
    ? emailSettingsDraft.value
    : savedEmailSettings;
  const emailSettingsDirty = !areEmailAlertSettingsEqual(
    emailDraft,
    savedEmailSettings
  );
  const emailMonitorLocation = emailDraft.location
    ? [
        emailDraft.location.name,
        emailDraft.location.admin1,
        emailDraft.location.country,
      ].filter(Boolean).join(", ")
    : "Choose a location to monitor";
  const selectedLocationDiffersFromEmailLocation = Boolean(
    emailDraft.location &&
    (
    Math.round(Number(emailDraft.location.latitude) * 1000000) !==
      Math.round(Number(selectedLocation.latitude) * 1000000) ||
    Math.round(Number(emailDraft.location.longitude) * 1000000) !==
      Math.round(Number(selectedLocation.longitude) * 1000000)
    )
  );
  const historyItems = useMemo(() => {
    const savedNotifications = notifications.map((item) => ({
      ...item,
      isNotification: true,
    }));
    const notificationIds = new Set(
      savedNotifications.map((item) => item.id)
    );
    const legacyHistory = history
      .filter((item) => !notificationIds.has(item.id))
      .map((item) => ({ ...item, isNotification: false }));
    return [...savedNotifications, ...legacyHistory].sort(
      (left, right) =>
        new Date(right.created_at || right.timestamp).getTime() -
        new Date(left.created_at || left.timestamp).getTime()
    );
  }, [history, notifications]);

  const aqiAlert = useMemo(() => getAQIAlert(aqi), [aqi]);
  const alertRequestKey = JSON.stringify([accountId, Number(aqi), pollutants]);
  const alertStateMatches = alertState.requestKey === alertRequestKey;
  const alertResult = alertStateMatches ? alertState.result : null;
  const alertRequestError = alertStateMatches ? alertState.error : "";
  const activeAlerts = useMemo(
    () => alertResult?.alerts || [],
    [alertResult]
  );

  useEffect(() => {
    let active = true;
    if (aqi == null || !Number.isFinite(Number(aqi))) return () => { active = false; };
    const requestKey = JSON.stringify([accountId, Number(aqi), pollutants]);
    getPersonalizedAlerts(Number(aqi), pollutants)
      .then((response) => {
        if (active) {
          setAlertState({ requestKey, result: response.data, error: "" });
        }
      })
      .catch((requestError) => {
        if (!active) return;
        console.error("Could not load profile-aware pollution alerts:", requestError);
        setAlertState({
          requestKey,
          result: null,
          error:
            requestError.response?.data?.error ||
            "Could not load profile-aware pollution alerts.",
        });
      });

    return () => { active = false; };
  }, [accountId, aqi, alertRequestKey, pollutants]);

  useEffect(() => {
    if (
      !isAuthenticated ||
      alertsLoading ||
      !alertsEnabled ||
      !alertResult
    ) return;

    let active = true;
    recordPollutionAlertEvent(
      activeAlerts.map(({ id, title }) => ({ id, title }))
    ).catch(() => {
      if (active) {
        setActionError({
          accountId,
          message: "Could not save your pollution alert history.",
        });
      }
    });

    return () => {
      active = false;
    };
  }, [
    activeAlerts,
    accountId,
    alertsEnabled,
    alertsLoading,
    isAuthenticated,
    recordPollutionAlertEvent,
    alertResult,
  ]);

  const handleAlertsEnabledChange = (enabled) => {
    updateEmailDraft((previous) => ({
      ...previous,
      alertsEnabled: enabled,
    }));
  };

  const updateEmailDraft = (update) => {
    if (emailSettingsSaveInFlight.current) return;
    setEmailSettingsSaveState({ accountId, status: "dirty" });
    setEmailSettingsSaveError({ accountId, message: "" });
    setEmailSettingsDraft((previous) => {
      const current = previous?.accountId === accountId
        ? previous.value
        : savedEmailSettings;
      return {
        accountId,
        value: update(current),
      };
    });
  };

  const handleSaveEmailSettings = async (event) => {
    event.preventDefault();
    if (emailSettingsSaveInFlight.current) return;
    emailSettingsSaveInFlight.current = true;
    setEmailSettingsSaving(true);
    setEmailSettingsSaveState({ accountId, status: "dirty" });
    setEmailSettingsSaveError({ accountId, message: "" });
    try {
      await savePollutionNotificationSettings({
        alerts_enabled: emailDraft.alertsEnabled,
        email_alerts_enabled: emailVerified && emailDraft.enabled,
        email_alert_preferences: emailDraft.preferences,
        location: emailDraft.location,
      });
      setEmailSettingsDraft({ accountId, value: emailDraft });
      setEmailSettingsSaveState({ accountId, status: "saved" });
    } catch (error) {
      console.error("Could not save pollution notification settings:", error);
      setEmailSettingsSaveError({
        accountId,
        message:
          error.response?.data?.error ||
          "Could not save notification settings. Check your connection and try again.",
      });
    } finally {
      emailSettingsSaveInFlight.current = false;
      setEmailSettingsSaving(false);
    }
  };

  const handleDeleteHistoryItem = async (id) => {
    setActionError(null);
    try {
      const item = historyItems.find((entry) => entry.id === id);
      if (item?.isNotification) {
        await deletePollutionNotification(id);
      } else {
        await deletePollutionAlertHistoryEntry(id);
      }
    } catch {
      setActionError({
        accountId,
        message: "Could not delete this pollution alert.",
      });
    }
  };

  const handleClearHistory = async () => {
    setActionError(null);
    try {
      await clearPollutionAlertHistory();
    } catch {
      setActionError({
        accountId,
        message: "Could not clear your pollution alert history.",
      });
    }
  };

  const handleMarkRead = async (item) => {
    try {
      await markPollutionNotificationRead(item.id);
    } catch (error) {
      setActionError({
        accountId,
        message:
          error.response?.data?.error ||
          "Could not mark this notification as read.",
      });
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllPollutionNotificationsRead();
    } catch (error) {
      setActionError({
        accountId,
        message:
          error.response?.data?.error ||
          "Could not mark notifications as read.",
      });
    }
  };

  const handleRefreshNotifications = async () => {
    setActionError(null);
    try {
      await refreshPollutionNotifications();
    } catch {
      // The provider records and exposes the refresh failure.
    }
  };

  const handleTestEmail = async () => {
    if (testEmailInFlight.current) return;
    testEmailInFlight.current = true;
    setTestEmailMessage("");
    setTestEmailError(false);
    setTestEmailSending(true);
    try {
      const response = await sendPollutionAlertTestEmail();
      if (response?.accepted !== true) {
        throw new Error("The email provider did not confirm acceptance.");
      }
      setTestEmailMessage(
        response.message || "The email provider accepted the test message."
      );
    } catch (error) {
      setTestEmailMessage(
        error.response?.data?.error ||
          error.message ||
          "The test email could not be accepted. Try again later."
      );
      setTestEmailError(true);
    } finally {
      testEmailInFlight.current = false;
      setTestEmailSending(false);
    }
  };

  const formatTime = (timestamp) =>
    timestamp
      ? new Date(timestamp).toLocaleString("en-IN", {
          dateStyle: "medium",
          timeStyle: "short",
        })
      : "Time unavailable";

  const hasCriticalAQI = [
    "sensitive",
    "unhealthy",
    "very-unhealthy",
    "hazardous",
  ].includes(aqiAlert.level);

  return (
    <section className={`pollution-alert pollution-alert-${aqiAlert.level}`}>
      <div className="pollution-alert-header">
        <div className="pollution-alert-icon">
          {hasCriticalAQI ? <AlertTriangle size={24} /> : <ShieldCheck size={24} />}
        </div>

        <div>
          <h2>Current Air Quality Status</h2>
          <p>
            {[selectedLocation.name, selectedLocation.admin1, selectedLocation.country]
              .filter(Boolean)
              .join(", ")}
            {selectedLocationSource === "fallback" ? " · Bengaluru fallback" : " · regional model estimate"}
          </p>
        </div>
      </div>

      <div className="pollution-alert-content">
        <h3>{aqiAlert.title}</h3>
        <p>{aqiAlert.message}</p>

        {aqi != null && Number.isFinite(Number(aqi)) && (
          <p className="pollution-alert-aqi">
            Current AQI: <strong>{Number(aqi).toFixed(0)}</strong>
            {category && ` · ${category}`}
          </p>
        )}

        <div className="pollution-alert-advice">
          <strong>Recommended action</strong>
          <p>{aqiAlert.advice}</p>
        </div>
      </div>

      {alertResult && (
        <p className="pollution-alert-note" role="status">
          {alertResult.guidance_type === "personalized"
            ? "Personalized with your saved profile."
            : "General guidance; complete your profile for personalization."}
          {" "}Outdoor data may not represent indoor air.
        </p>
      )}

      {activeAlerts.length > 0 && (
        <div className="pollution-active-alerts">
          <h3>
            <AlertTriangle size={18} />
            Additional Active Alerts ({activeAlerts.length})
          </h3>

          {activeAlerts.map((item) => (
            <div className="pollution-active-alert" key={item.id}>
              <strong>{item.title}</strong>
              <p>{item.message}</p>
              <small>{item.advice}</small>
            </div>
          ))}
        </div>
      )}

      {!isAuthenticated && (
        <p className="pollution-alert-preferences">
          Sign in to manage notification channels and save alert history.
        </p>
      )}
      {isAuthenticated && (
        <form
          className="pollution-email-settings notification-settings"
          onSubmit={handleSaveEmailSettings}
          aria-busy={emailSettingsSaving}
        >
          <div className="pollution-email-settings-heading">
            <Activity size={19} aria-hidden="true" />
            <div>
              <h3>Notification channels</h3>
              <p>
                Choose where threshold alerts are delivered. Background
                monitoring continues while the website is closed.
              </p>
            </div>
          </div>

          {alertsError && (
            <p role="alert" className="pollution-alert-error">
              {alertsError}
            </p>
          )}
          {alertsLoading ? (
            <p role="status">Loading saved notification settings…</p>
          ) : alertsError ? null : (
            <>
              <NotificationToggle
                label="In-app notifications"
                checked={emailDraft.alertsEnabled}
                disabled={emailSettingsSaving}
                onChange={handleAlertsEnabledChange}
              />
              <NotificationToggle
                label="Send pollution alerts to my registered email"
                checked={emailVerified && emailDraft.enabled}
                disabled={!emailVerified || emailSettingsSaving}
                onChange={(enabled) => updateEmailDraft((previous) => ({
                  ...previous,
                  enabled,
                }))}
              />

              <div className="notification-settings-status-grid">
                <div className="notification-status-card">
                  <span className="notification-status-icon">
                    <Mail size={16} aria-hidden="true" />
                  </span>
                  <div>
                    <strong>{registeredEmail || "Registered email unavailable"}</strong>
                    <small>
                      {emailVerified
                        ? "Email verified"
                        : "Email alerts stay disabled until this address is verified"}
                    </small>
                  </div>
                </div>
                <div className="notification-status-card">
                  <span className="notification-status-icon">
                    <Send size={16} aria-hidden="true" />
                  </span>
                  <div>
                    <strong>
                      {emailDeliveryStatus?.status === "sent"
                        ? "Last email accepted"
                        : emailDeliveryStatus?.status === "failed"
                          ? "Last email attempt failed"
                          : emailDeliveryStatus?.status === "sending"
                            ? "Email being sent"
                            : "No email delivery recorded"}
                    </strong>
                    <small>
                      {emailDeliveryStatus?.updated_at
                        ? formatTime(emailDeliveryStatus.updated_at)
                        : "Provider status will appear after an attempt"}
                      {emailDeliveryStatus?.error_type
                        ? ` · ${emailDeliveryStatus.error_type}`
                        : ""}
                    </small>
                  </div>
                </div>
              </div>

              <div className="notification-location-card">
                <div className="notification-location-copy">
                  <span className="notification-status-icon">
                    <MapPin size={16} aria-hidden="true" />
                  </span>
                  <div>
                    <strong>Dedicated monitoring location</strong>
                    <small>{emailMonitorLocation}</small>
                  </div>
                </div>
                <button
                  type="button"
                  className="notification-secondary-button"
                  disabled={emailSettingsSaving}
                  onClick={() => updateEmailDraft((previous) => ({
                    ...previous,
                    location: selectedLocation,
                  }))}
                >
                  Use selected app location
                </button>
              </div>
              {selectedLocationDiffersFromEmailLocation && (
                <p className="pollution-email-status" role="status">
                  Monitoring uses its saved location until you choose the
                  selected app location and save.
                </p>
              )}
              {!emailVerified && (
                <p className="notification-inline-warning" role="status">
                  Email notifications are disabled until {registeredEmail || "your registered address"} is verified.
                  In-app notifications can still be enabled independently.
                </p>
              )}
              {emailDraft.enabled && emailVerified && (
                <p className="notification-inline-message" role="status">
                  Eligible email alerts are deferred from 22:00 to 07:00 in
                  the saved monitoring location’s timezone. In-app history
                  remains available immediately.
                </p>
              )}

              <div className="pollution-email-thresholds">
                <div className="notification-threshold-intro">
                  <strong>AQI &amp; pollutant thresholds</strong>
                  <small>
                    These thresholds apply to both enabled channels.
                  </small>
                </div>
                <label className="pollution-email-threshold">
                  <span>
                    <input
                      type="checkbox"
                      checked={emailDraft.preferences.aqi.enabled}
                      disabled={emailSettingsSaving}
                      onChange={(event) => updateEmailDraft((previous) => ({
                        ...previous,
                        preferences: {
                          ...previous.preferences,
                          aqi: {
                            ...previous.preferences.aqi,
                            enabled: event.target.checked,
                          },
                        },
                      }))}
                    />
                    AQI exceeds
                  </span>
                  <input
                    type="number"
                    min="0"
                    max="500"
                    step="1"
                    value={emailDraft.preferences.aqi.threshold}
                    aria-label="AQI email alert threshold"
                    disabled={emailSettingsSaving}
                    onChange={(event) => updateEmailDraft((previous) => ({
                      ...previous,
                      preferences: {
                        ...previous.preferences,
                        aqi: {
                          ...previous.preferences.aqi,
                          threshold: event.target.value,
                        },
                      },
                    }))}
                  />
                </label>
                {Object.entries(emailDraft.preferences.pollutants).map(
                  ([key, setting]) => (
                    <label className="pollution-email-threshold" key={key}>
                      <span>
                        <input
                          type="checkbox"
                          checked={setting.enabled}
                          disabled={emailSettingsSaving}
                          onChange={(event) => updateEmailDraft((previous) => ({
                            ...previous,
                            preferences: {
                              ...previous.preferences,
                              pollutants: {
                                ...previous.preferences.pollutants,
                                [key]: {
                                  ...previous.preferences.pollutants[key],
                                  enabled: event.target.checked,
                                },
                              },
                            },
                          }))}
                        />
                        {POLLUTANT_LABELS[key]} exceeds
                      </span>
                      <input
                        type="number"
                        min="0"
                        max="100000"
                        step="any"
                        value={setting.threshold}
                        aria-label={`${POLLUTANT_LABELS[key]} email alert threshold`}
                        disabled={emailSettingsSaving}
                        onChange={(event) => updateEmailDraft((previous) => ({
                          ...previous,
                          preferences: {
                            ...previous.preferences,
                            pollutants: {
                              ...previous.preferences.pollutants,
                              [key]: {
                                ...previous.preferences.pollutants[key],
                                threshold: event.target.value,
                              },
                            },
                          },
                        }))}
                      />
                    </label>
                  )
                )}
              </div>
              <div className="notification-settings-actions">
                {(emailSettingsDirty ||
                  currentEmailSettingsSaveState === "saved") && (
                  <button
                    type="submit"
                    className="pollution-email-save"
                    disabled={emailSettingsSaving || !emailSettingsDirty}
                    aria-busy={emailSettingsSaving}
                  >
                    {emailSettingsSaving ? "Saving..." : emailSettingsDirty ? (
                      "Save Notification Settings"
                    ) : (
                      <>
                        <Check size={15} aria-hidden="true" />
                        Saved
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  className="notification-secondary-button"
                  disabled={!emailVerified || testEmailSending}
                  onClick={handleTestEmail}
                >
                  <Send size={15} aria-hidden="true" />
                  {testEmailSending ? "Sending..." : "Send Test Email"}
                </button>
              </div>
              {currentEmailSettingsSaveError && (
                <p className="pollution-alert-error" role="alert">
                  {currentEmailSettingsSaveError}
                </p>
              )}
              {testEmailMessage && (
                <p
                  className={`notification-inline-message${testEmailError ? " notification-test-email-error" : ""}`}
                  role={testEmailError ? "alert" : "status"}
                >
                  {testEmailMessage}
                </p>
              )}
            </>
          )}
        </form>
      )}

      <div className="pollution-alert-history">
        <div className="pollution-history-heading">
          <div className="notification-history-title">
            <h3>
              <Clock size={18} />
              Notification history
            </h3>
            <span className="notification-unread-count">
              {unreadNotificationCount} unread
            </span>
          </div>
          <div className="notification-history-actions">
            <button
              type="button"
              onClick={handleRefreshNotifications}
              className={`notification-icon-action${notificationsRefreshing ? " is-refreshing" : ""}`}
              aria-label="Refresh notification history"
              title={notificationsRefreshing ? "Refreshing…" : "Refresh"}
              disabled={notificationsRefreshing}
              aria-busy={notificationsRefreshing}
            >
              <RefreshCw size={15} />
            </button>
            {unreadNotificationCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="notification-secondary-button"
              >
                <CheckCheck size={15} />
                Mark all read
              </button>
            )}
            {historyItems.length > 0 && (
              <button
                type="button"
                onClick={handleClearHistory}
                className="pollution-clear-history"
              >
                <Trash2 size={15} />
                Clear all
              </button>
            )}
          </div>
        </div>

        {notificationsRefreshing && (
          <p role="status" className="notification-refresh-status">
            Refreshing notification history…
          </p>
        )}
        {notificationsError && (
          <p role="alert" className="pollution-alert-error">
            {notificationsError}
          </p>
        )}
        {alertsLoading ? (
          <p>Loading saved alert history...</p>
        ) : historyItems.length === 0 ? (
          <div className="notification-empty-state">
            <span><Bell size={20} aria-hidden="true" /></span>
            <strong>You’re all caught up</strong>
            <p>New alerts will appear here when a configured threshold is crossed.</p>
          </div>
        ) : (
          historyItems.map((item) => (
            <article
              className={`pollution-history-item${item.in_app_enabled && !item.read_at ? " is-unread" : ""}`}
              key={item.id}
            >
              <div className="pollution-history-item-heading">
                <div className="notification-history-item-title">
                  <strong>{item.title}</strong>
                  {item.in_app_enabled && (
                    <small className="pollution-history-channel">In-app</small>
                  )}
                  {item.email_status === "sent" && (
                    <small className="pollution-history-channel">Email accepted</small>
                  )}
                  {item.email_status === "pending" && (
                    <small className="notification-delivery-pending">Email pending</small>
                  )}
                  {item.email_status === "failed" && (
                    <small className="notification-delivery-failed">Email failed</small>
                  )}
                </div>
                <div className="notification-history-item-actions">
                  {item.in_app_enabled && !item.read_at && (
                    <button
                      type="button"
                      className="notification-icon-action"
                      onClick={() => handleMarkRead(item)}
                      title="Mark as read"
                      aria-label={`Mark ${item.title} as read`}
                    >
                      <Check size={16} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="pollution-delete-history-item"
                    onClick={() => handleDeleteHistoryItem(item.id)}
                    title="Delete this alert"
                    aria-label={`Delete ${item.title}`}
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              <small>{formatTime(item.created_at || item.timestamp)}</small>

              {item.details?.length > 0 && (
                <ul>
                  {item.details.map((detail, index) => (
                    <li key={`${item.id}-${index}`}>{detail}</li>
                  ))}
                </ul>
              )}
              {item.email_error_type && (
                <small className="notification-delivery-failed">
                  Last email attempt: {item.email_error_type}
                </small>
              )}
            </article>
          ))
        )}
      </div>

      {(currentActionError || alertRequestError) && (
        <p role="alert" className="pollution-alert-error">
          {currentActionError || alertRequestError}
        </p>
      )}

    </section>
  );
}

export default PollutionAlerts;
