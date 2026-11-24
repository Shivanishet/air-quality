
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bell,
  ShieldCheck,
  Clock,
  Trash2,
  X,
} from "lucide-react";

const HISTORY_KEY = "aiguardPollutionAlertHistory";
const LAST_ALERT_KEY = "aiguardLastPollutionAlert";

const POLLUTANT_THRESHOLDS = [
  { key: "pm2_5", name: "PM2.5", threshold: 15, unit: "µg/m³" },
  { key: "pm10", name: "PM10", threshold: 45, unit: "µg/m³" },
  { key: "carbon_monoxide", name: "Carbon Monoxide", threshold: 4000, unit: "µg/m³" },
  { key: "nitrogen_dioxide", name: "Nitrogen Dioxide", threshold: 25, unit: "µg/m³" },
  { key: "sulphur_dioxide", name: "Sulphur Dioxide", threshold: 40, unit: "µg/m³" },
  { key: "ozone", name: "Ozone", threshold: 100, unit: "µg/m³" },
];

function getSavedProfile() {
  try {
    const saved = localStorage.getItem("aiguardHealthProfile");
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

function getSavedHistory() {
  try {
    const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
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

function PollutionAlerts({ aqi, category, pollutants = {} }) {
  const [profile, setProfile] = useState(getSavedProfile);

  const [notificationsEnabled, setNotificationsEnabled] = useState(
    typeof window !== "undefined" &&
    "Notification" in window &&
    Notification.permission === "granted"
  );

  const [history, setHistory] = useState(getSavedHistory);

  useEffect(() => {
    const updateProfile = () => setProfile(getSavedProfile());

    window.addEventListener("healthProfileUpdated", updateProfile);
    return () => window.removeEventListener("healthProfileUpdated", updateProfile);
  }, []);

  // Keep history synchronized with browser storage.
  useEffect(() => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  }, [history]);

  const aqiAlert = getAQIAlert(aqi);

  const personalAlert = useMemo(() => {
    if (!profile || aqi == null || !Number.isFinite(Number(aqi))) {
      return null;
    }

    const sensitive =
      profile.respiratory_sensitivity !== "none" ||
      profile.age_group === "under_18" ||
      profile.age_group === "above_60";

    const highExposure = Number(profile.exposure_hours) >= 4;

    if (Number(aqi) > 100 && sensitive) {
      return {
        id: "personal-health",
        title: "Personalized health precaution",
        message: "Your saved health profile indicates increased sensitivity to pollution.",
        advice: "Consider reducing prolonged outdoor activity.",
      };
    }

    if (Number(aqi) > 150 && highExposure) {
      return {
        id: "personal-exposure",
        title: "High outdoor exposure warning",
        message: "Your daily outdoor exposure is relatively high during unhealthy air conditions.",
        advice: "Consider reducing outdoor exposure time.",
      };
    }

    return null;
  }, [aqi, profile]);

  const pollutantAlerts = useMemo(() => {
    return POLLUTANT_THRESHOLDS
      .filter((item) => {
        const value = Number(pollutants[item.key]);
        return (
          pollutants[item.key] != null &&
          pollutants[item.key] !== "" &&
          Number.isFinite(value) &&
          value > item.threshold
        );
      })
      .map((item) => ({
        id: `pollutant-${item.key}`,
        title: `${item.name} reading is elevated`,
        message: `${item.name} is currently ${Number(pollutants[item.key]).toFixed(2)} ${item.unit}.`,
        advice: "Consider limiting prolonged outdoor exposure.",
      }));
  }, [pollutants]);

  const activeAlerts = useMemo(() => {
    const alerts = [];

    if (["sensitive", "unhealthy", "very-unhealthy", "hazardous"].includes(aqiAlert.level)) {
      alerts.push({
        id: `aqi-${aqiAlert.level}`,
        title: aqiAlert.title,
        message: aqiAlert.message,
        advice: aqiAlert.advice,
      });
    }

    if (personalAlert) alerts.push(personalAlert);
    alerts.push(...pollutantAlerts);

    return alerts;
  }, [aqiAlert, personalAlert, pollutantAlerts]);

  // Generate a new history entry and notification when the alert state changes.
  useEffect(() => {
    const signature = activeAlerts
      .map((item) => item.id)
      .sort()
      .join("|");

    const previousSignature = localStorage.getItem(LAST_ALERT_KEY) || "";

    if (signature === previousSignature) return;

    localStorage.setItem(LAST_ALERT_KEY, signature);

    if (!signature) return;

    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      title: activeAlerts.length === 1
        ? activeAlerts[0].title
        : `${activeAlerts.length} pollution alerts detected`,
      details: activeAlerts.map((item) => item.title),
    };

    setHistory((previous) => [entry, ...previous].slice(0, 10));

    if (
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      const notification = new Notification("AIGuard Pollution Alert", {
        body: activeAlerts.map((item) => item.title).join(". "),
        tag: "aiguard-pollution-alert",
      });

      notification.onclick = () => window.focus();
    }
  }, [activeAlerts]);

  const requestNotificationPermission = async () => {
    if (!("Notification" in window)) {
      window.alert("Your browser does not support notifications.");
      return;
    }

    try {
      const permission = await Notification.requestPermission();
      setNotificationsEnabled(permission === "granted");

      if (permission === "granted") {
        new Notification("AIGuard AI", {
          body: "Browser notifications are enabled successfully.",
        });
      } else {
        window.alert("Notification permission was not granted. Check your browser site settings.");
      }
    } catch (error) {
      console.error("Notification permission error:", error);
      window.alert("Could not enable notifications.");
    }
  };

  // Delete one history entry.
  const deleteHistoryItem = (id) => {
    setHistory((previous) => previous.filter((item) => item.id !== id));
  };

  // Delete all history entries.
  const clearHistory = () => {
  setHistory([]);
  localStorage.removeItem(HISTORY_KEY);
  localStorage.removeItem(LAST_ALERT_KEY);
};

  const formatTime = (timestamp) =>
    new Date(timestamp).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });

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
          <h3>Intelligent Pollution Alert System</h3>
          <p>Current Bengaluru air quality monitoring</p>
        </div>
      </div>

      <div className="pollution-alert-content">
        <h4>{aqiAlert.title}</h4>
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

      {profile && (
        <div className="pollution-personalization">
          <h4>Health Profile Monitoring</h4>
          <p>
            {profile.respiratory_sensitivity !== "none"
              ? `Respiratory sensitivity: ${profile.respiratory_sensitivity}`
              : "No respiratory sensitivity selected"}
          </p>
          <p>Age group: {profile.age_group}</p>
          <p>Daily outdoor exposure: {profile.exposure_hours} hours</p>
        </div>
      )}

      {activeAlerts.length > 0 && (
        <div className="pollution-active-alerts">
          <h4>
            <AlertTriangle size={18} />
            Additional Active Alerts ({activeAlerts.length})
          </h4>

          {activeAlerts.map((item) => (
            <div className="pollution-active-alert" key={item.id}>
              <strong>{item.title}</strong>
              <p>{item.message}</p>
              <small>{item.advice}</small>
            </div>
          ))}
        </div>
      )}

      <div className="pollution-alert-footer">
        <button
          type="button"
          onClick={requestNotificationPermission}
          disabled={notificationsEnabled}
        >
          <Bell size={16} />
          {notificationsEnabled ? "Notifications enabled" : "Enable browser notifications"}
        </button>
      </div>

      <div className="pollution-alert-history">
        <div className="pollution-history-heading">
          <h4>
            <Clock size={18} />
            Alert History
          </h4>

          {history.length > 0 && (
            <button
              type="button"
              onClick={clearHistory}
              className="pollution-clear-history"
            >
              <Trash2 size={15} />
              Clear all
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <p>No previous pollution alerts recorded.</p>
        ) : (
          history.map((item) => (
            <div className="pollution-history-item" key={item.id}>
              <div className="pollution-history-item-heading">
                <strong>{item.title}</strong>

                <button
                  type="button"
                  className="pollution-delete-history-item"
                  onClick={() => deleteHistoryItem(item.id)}
                  title="Delete this alert"
                  aria-label={`Delete ${item.title}`}
                >
                  <X size={16} />
                </button>
              </div>

              <small>{formatTime(item.timestamp)}</small>

              <ul>
                {item.details.map((detail, index) => (
                  <li key={`${item.id}-${index}`}>{detail}</li>
                ))}
              </ul>
            </div>
          ))
        )}
      </div>

      <p className="pollution-alert-note">
        General air-quality guidance and indicative pollutant triggers,
        not medical advice or regulatory determinations.
      </p>
    </section>
  );
}

export default PollutionAlerts;
