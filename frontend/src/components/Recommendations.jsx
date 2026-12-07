
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getHealthAwareRecommendations } from "../services/api";
import { useUserPreferences } from "../contexts/user-preferences-context";

const MAX_ACTIVITY_DURATION_MINUTES = 1440;

function Recommendations({ compact = false }) {
  const [activity, setActivity] = useState("walking");
  const [customActivityName, setCustomActivityName] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("30");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const {
    selectedLocation,
    airQualityLocationLoading,
    healthProfileLoading,
  } = useUserPreferences();
  const numericDuration = durationMinutes.trim() === ""
    ? Number.NaN
    : Number(durationMinutes);
  const inputError =
    activity === "custom" && !customActivityName.trim()
      ? "Enter a name for your custom activity."
      : !Number.isFinite(numericDuration) ||
          numericDuration <= 0 ||
          numericDuration > MAX_ACTIVITY_DURATION_MINUTES
        ? `Enter a positive duration up to ${MAX_ACTIVITY_DURATION_MINUTES} minutes.`
        : "";
  const visibleError = inputError || error;
  useEffect(() => {
    if (airQualityLocationLoading || healthProfileLoading) return undefined;
    let active = true;
    if (inputError) {
      return () => { active = false; };
    }

    const fetchRecommendations = async () => {
      try {
        setLoading(true);
        setError("");
        setData(null);
        const response = await getHealthAwareRecommendations(
          activity,
          numericDuration,
          selectedLocation,
          activity === "custom" ? customActivityName.trim() : undefined
        );

        if (!active) return;
        setData(response.data);
      } catch (err) {
        if (!active) return;
        console.error("Recommendations error:", err);
        setError(
          err.response?.data?.error ||
            "Unable to load recommendations. Please try again."
        );
      } finally {
        if (active) setLoading(false);
      }
    };
    const timer = window.setTimeout(() => { void fetchRecommendations(); }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    activity,
    airQualityLocationLoading,
    customActivityName,
    durationMinutes,
    healthProfileLoading,
    inputError,
    numericDuration,
    selectedLocation,
  ]);

  return (
    <section
      className={`recommendations-section ${compact ? "recommendations-compact" : ""}`}
      id="recommendations"
    >
      <div className="recommendation-selector">
        <label htmlFor="activity">Select your activity</label>

        <select
          id="activity"
          value={activity}
          onChange={(e) => setActivity(e.target.value)}
        >
          <option value="walking">Walking</option>
          <option value="running">Running</option>
          <option value="cycling">Cycling</option>
          <option value="outdoor_work">Outdoor Work</option>
          <option value="indoor">Indoor Activities</option>
          <option value="custom">Other / Custom Activity</option>
        </select>

        {activity === "custom" && (
          <>
            <label htmlFor="custom-activity-name">Activity name</label>
            <input
              id="custom-activity-name"
              className="recommendation-input"
              type="text"
              value={customActivityName}
              maxLength={80}
              placeholder="e.g. Gardening or walking the dog"
              onChange={(event) => setCustomActivityName(event.target.value)}
            />
          </>
        )}

        <label htmlFor="recommendation-duration">
          Planned activity duration
        </label>
        <input
          id="recommendation-duration"
          className="recommendation-input"
          type="number"
          min="0"
          max={MAX_ACTIVITY_DURATION_MINUTES}
          step="any"
          inputMode="decimal"
          value={durationMinutes}
          onChange={(event) => setDurationMinutes(event.target.value)}
        />
        <span className="recommendation-duration-hint">
          Enter any positive duration up to {MAX_ACTIVITY_DURATION_MINUTES} minutes.
        </span>
      </div>

      {loading && (
        <p className="recommendation-loading">
          Loading personalized recommendations...
        </p>
      )}

      {visibleError && (
        <p className="recommendation-error" role="alert">{visibleError}</p>
      )}

      {data && !loading && !visibleError && (
        <div className="recommendation-content">
          {data.personalization?.guidance_type === "general" && (
            <p className="recommendation-note" role="status">
              Showing general guidance because essential profile details are
              incomplete.{" "}
              <Link to="/profile">Complete personal information</Link>
            </p>
          )}
          <div className="recommendation-alert">
            <h3>{data.alert}</h3>

            <p>
              Selected activity:{" "}
              <strong>
                {data.activity === "custom"
                  ? data.custom_activity_name
                  : {
                      walking: "Walking",
                      running: "Running",
                      cycling: "Cycling",
                      outdoor_work: "Outdoor Work",
                      indoor: "Indoor Activities",
                    }[data.activity] || data.activity}
              </strong>
            </p>

            <p>
              Current AQI: <strong>{data.current_us_aqi}</strong>
              {data.city ? ` · ${[data.city, data.admin1, data.country].filter(Boolean).join(", ")}` : ""}
            </p>

            <p>
              Category: <strong>{data.aqi_category}</strong>
            </p>

            {data.pollutant_assessments && (
              <div className="recommendation-pollutants">
                {Object.values(data.pollutant_assessments).map((assessment) => (
                  <p key={assessment.key}>
                    <strong>{assessment.name}: {assessment.level}</strong>
                    {assessment.measured_value != null &&
                      ` — ${assessment.measured_value} ${assessment.unit}`}
                  </p>
                ))}
              </div>
            )}

            <p>
              Selected activity duration:{" "}
              <strong>{data.activity_duration_minutes} minutes</strong>
            </p>

            <p>{data.health_message}</p>
          </div>

          {!compact && (
            <>
              <div className="recommendation-list">
                <h3>Recommended Actions</h3>

                <ul>
                  {data.recommendations.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </div>

              <p className="recommendation-note">{data.note}</p>
            </>
          )}
          {compact && data.note && (
            <p className="recommendation-note compact-recommendation-note">
              {data.note}
            </p>
          )}

        </div>
      )}
    </section>
  );
}

export default Recommendations;
