
import { useEffect, useMemo, useState } from "react";
import { getForecast } from "../services/api";
import { useUserPreferences } from "../contexts/user-preferences-context";
import {
  findRecommendedActivitySlots,
  getActivityAQIThreshold,
} from "../utils/activityPlanner";

const DEFAULT_ACTIVITY_PREFERENCES = {
  activity: "walking",
  duration: 1,
};
const DEFAULT_HEALTH_PROFILE = {
  age_group: "18_60",
  respiratory_sensitivity: "none",
  activity_level: "moderate",
};

// Get AQI category.
function getAQICategory(aqi) {
  if (aqi <= 50) return "Good";
  if (aqi <= 100) return "Moderate";
  if (aqi <= 150) return "Unhealthy for sensitive groups";
  if (aqi <= 200) return "Unhealthy";
  if (aqi <= 300) return "Very unhealthy";

  return "Hazardous";
}

// Format forecast time.
function formatTime(dateString) {
  return new Date(dateString).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

// Generate personalized guidance.
function getPersonalizedGuidance(activity, threshold) {
  return (
    `Every forecast hour in this ${activity.replace("_", " ")} slot is at or ` +
    `below your conservative planning threshold of ${threshold}. AQI alone ` +
    "cannot establish that outdoor activity is completely safe."
  );
}

function SmartActivityPlanner() {
  const {
    healthProfile: savedHealthProfile,
    healthProfileLoading,
    activityPreferences: savedActivityPreferences,
    activityPreferencesLoading,
    activityPreferencesError,
    saveActivityPreferences,
  } = useUserPreferences();
  const activityPreferences = savedActivityPreferences ||
    DEFAULT_ACTIVITY_PREFERENCES;
  const healthProfile = useMemo(
    () => ({ ...DEFAULT_HEALTH_PROFILE, ...savedHealthProfile }),
    [savedHealthProfile]
  );

  const [forecast, setForecast] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [preferenceError, setPreferenceError] = useState("");
  const [savingPreferences, setSavingPreferences] = useState(false);

  const activity = activityPreferences.activity;
  const duration = activityPreferences.duration;

  const updateActivityPreferences = async (preferences) => {
    setSavingPreferences(true);
    setPreferenceError("");
    try {
      await saveActivityPreferences(preferences);
    } catch (requestError) {
      setPreferenceError(
        requestError.response?.data?.error ||
          "Unable to save your activity preferences. Please try again."
      );
    } finally {
      setSavingPreferences(false);
    }
  };

  // Fetch AQI forecast.
  useEffect(() => {
    const fetchForecast = async () => {
      try {
        setLoading(true);
        setError("");

        const response = await getForecast();

        setForecast(response.data.forecast || []);
      } catch (err) {
        console.error("Planner forecast error:", err);

        setError("Unable to load forecast data.");
      } finally {
        setLoading(false);
      }
    };

    fetchForecast();
  }, []);

  const preferredAQIThreshold = getActivityAQIThreshold(
    activity,
    healthProfile,
    duration
  );

  // Generate recommended activity time slots.
  const recommendedSlots = useMemo(() => {
    return findRecommendedActivitySlots(forecast, {
      activity,
      duration,
      healthProfile,
    });
  }, [
    forecast,
    duration,
    activity,
    healthProfile,
  ]);

  if (loading || healthProfileLoading || activityPreferencesLoading) {
    return <p>Loading activity planner...</p>;
  }

  if (error) {
    return (
      <p className="error-message">
        {error}
      </p>
    );
  }

  return (
    <section className="planner-section">
      <h3>Health-Aware Smart Activity Planner</h3>

      <p>
        Find activity times using predicted AQI, your health
        profile, activity intensity and duration.
      </p>

      {/* Activity controls */}
      <div className="planner-controls">
        <div>
          <label htmlFor="planner-activity">
            Activity
          </label>

          <select
            id="planner-activity"
            value={activity}
            disabled={savingPreferences}
            onChange={(e) => updateActivityPreferences({
              activity: e.target.value,
              duration,
            })}
          >
            <option value="walking">Walking</option>
            <option value="running">Running</option>
            <option value="cycling">Cycling</option>
            <option value="outdoor_work">
              Outdoor work
            </option>
          </select>
        </div>

        <div>
          <label htmlFor="planner-duration">
            Duration
          </label>

          <select
            id="planner-duration"
            value={duration}
            disabled={savingPreferences}
            onChange={(e) => updateActivityPreferences({
              activity,
              duration: Number(e.target.value),
            })}
          >
            <option value={1}>1 hour</option>
            <option value={2}>2 hours</option>
            <option value={3}>3 hours</option>
          </select>
        </div>
      </div>

      {/* Health profile */}
      <div className="planner-note">
        <strong>Your saved health profile</strong>

        <p>
          Age group: {healthProfile.age_group}
        </p>

        <p>
          Respiratory sensitivity:{" "}
          {healthProfile.respiratory_sensitivity}
        </p>

        <p>
          Activity intensity:{" "}
          {healthProfile.activity_level}
        </p>
      </div>

      <p className="planner-note">
        {savingPreferences
          ? "Saving your preferences..."
          : "Preferences are saved automatically to your account."}
      </p>
      {(activityPreferencesError || preferenceError) && (
        <p className="error-message" role="alert">
          {preferenceError || activityPreferencesError}
        </p>
      )}

      {/* Recommended slots */}
      <h4>Personalized recommended time slots</h4>

      {recommendedSlots.slots.length === 0 ? (
        <p className="planner-note" role="status">
          No suitable time slots found in the available forecast period.
          Consider reducing outdoor activity or checking again later.
        </p>
      ) : (
        <>
          <div className="planner-results">
            {recommendedSlots.slots.map(
              (slot, index) => (
                <div
                  className="planner-card"
                  key={slot.start}
                >
                  <span>
                    {index === 0
                      ? "Lowest predicted AQI"
                      : `Option ${index + 1}`}
                  </span>

                  <h4>
                    {formatTime(slot.start)} –{" "}
                    {formatTime(slot.end)}
                  </h4>

                  <p>
                    Average predicted AQI:{" "}
                    <strong>
                      {slot.averageAQI.toFixed(1)}
                    </strong>
                  </p>

                  <p>
                    Highest AQI during activity:{" "}
                    <strong>{slot.maximumAQI.toFixed(1)}</strong>
                  </p>

                  <p>
                    Category:{" "}
                    {getAQICategory(slot.maximumAQI)}
                  </p>

                  <p>
                    {getPersonalizedGuidance(
                      activity,
                      preferredAQIThreshold
                    )}
                  </p>

                  <small>
                    {new Date(
                      slot.start
                    ).toLocaleDateString()}
                  </small>
                </div>
              )
            )}
          </div>
        </>
      )}

      <p className="planner-note">
        The preferred AQI thresholds are conservative project
        heuristics, not personalized medical thresholds.
        Forecasts and recommendations are educational and
        should not replace medical advice.
      </p>
    </section>
  );
}

export default SmartActivityPlanner;
