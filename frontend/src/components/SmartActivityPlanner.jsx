
import { useEffect, useMemo, useState } from "react";
import { getForecast } from "../services/api";
import { useUserPreferences } from "../contexts/user-preferences-context";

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
function getPersonalizedGuidance(aqi, conservativeProfile) {
  if (aqi <= 50) {
    return "Preferred AQI range. This is the lowest AQI category.";
  }

  if (aqi <= 100) {
    return conservativeProfile
      ? "Caution: Consider reducing prolonged or intense outdoor activity."
      : "Moderate air quality. Most people can continue normal activities.";
  }

  if (aqi <= 150) {
    return "Consider reducing prolonged outdoor exertion, especially if sensitive to pollution.";
  }

  if (aqi <= 200) {
    return "Avoid prolonged or intense outdoor activity. Consider an indoor alternative.";
  }

  return "Very high pollution. Avoid outdoor exercise and consider staying indoors.";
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

  // Determine whether conservative recommendations are needed.
  const conservativeProfile =
    healthProfile.age_group !== "18_60" ||
    healthProfile.respiratory_sensitivity !== "none" ||
    healthProfile.activity_level === "high" ||
    activity === "running" ||
    activity === "cycling";

  const preferredAQIThreshold = conservativeProfile ? 50 : 100;

  // Generate recommended activity time slots.
  const recommendedSlots = useMemo(() => {
    const now = new Date();

    const futureForecast = forecast
      .filter(
        (item) => new Date(item.forecast_time) > now
      )
      .sort(
        (a, b) =>
          new Date(a.forecast_time) -
          new Date(b.forecast_time)
      );

    const slots = [];

    for (
      let i = 0;
      i <= futureForecast.length - duration;
      i++
    ) {
      const window = futureForecast.slice(
        i,
        i + duration
      );

      // Ensure forecast hours are consecutive.
      const isConsecutive = window.every(
        (item, index) => {
          if (index === 0) return true;

          const previous = new Date(
            window[index - 1].forecast_time
          );

          const current = new Date(
            item.forecast_time
          );

          return (
            current - previous === 60 * 60 * 1000
          );
        }
      );

      if (!isConsecutive) continue;

      const averageAQI =
        window.reduce(
          (sum, item) =>
            sum + Number(item.predicted_us_aqi),
          0
        ) / duration;

      const start = window[0].forecast_time;

      const end = new Date(
        new Date(
          window[window.length - 1].forecast_time
        ).getTime() + 60 * 60 * 1000
      );

      slots.push({
        start,
        end,
        averageAQI,
      });
    }

    // Sort by lowest predicted AQI.
    const sortedSlots = slots.sort(
      (a, b) => a.averageAQI - b.averageAQI
    );

    // Prefer slots meeting the health-aware threshold.
    const preferredSlots = sortedSlots.filter(
      (slot) =>
        slot.averageAQI <= preferredAQIThreshold
    );

    return {
      slots: (
        preferredSlots.length > 0
          ? preferredSlots
          : sortedSlots
      ).slice(0, 3),

      hasPreferredSlots: preferredSlots.length > 0,
    };
  }, [
    forecast,
    duration,
    preferredAQIThreshold,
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
        <p>
          No suitable forecast time slots are available.
        </p>
      ) : (
        <>
          {!recommendedSlots.hasPreferredSlots && (
            <p className="planner-note">
              No forecast slots meet your preferred AQI
              threshold of {preferredAQIThreshold}.
              Showing the three lowest-AQI alternatives instead.
            </p>
          )}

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
                    Category:{" "}
                    {getAQICategory(slot.averageAQI)}
                  </p>

                  <p>
                    {getPersonalizedGuidance(
                      slot.averageAQI,
                      conservativeProfile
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
