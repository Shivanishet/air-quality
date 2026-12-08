
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getHealthAwareRecommendations } from "../services/api";
import { useUserPreferences } from "../contexts/user-preferences-context";

const MAX_ACTIVITY_DURATION_MINUTES = 1440;

function Recommendations({ compact = false, onSelectionChange }) {
  const {
    selectedLocation,
    airQualityLocationLoading,
    healthProfileLoading,
    activityPreferences,
    activityPreferencesLoading,
  } = useUserPreferences();
  const savedSchedule = Array.isArray(activityPreferences?.schedule)
    ? activityPreferences.schedule[0]
    : null;
  const restoredActivity =
    savedSchedule?.activity ||
    (typeof activityPreferences?.activity === "string"
      ? activityPreferences.activity
      : "walking");
  const restoredDuration =
    Number(savedSchedule?.duration_minutes) ||
    Number(activityPreferences?.duration) * 60 ||
    30;
  const [activityOverride, setActivityOverride] = useState(null);
  const [customActivityNameOverride, setCustomActivityNameOverride] =
    useState(null);
  const [customActivityIntensity, setCustomActivityIntensity] = useState("");
  const [customActivitySetting, setCustomActivitySetting] = useState("");
  const [durationMinutesOverride, setDurationMinutesOverride] = useState(null);
  const [plannedDateOverride, setPlannedDateOverride] = useState(null);
  const activity = activityOverride ?? restoredActivity;
  const customActivityName =
    customActivityNameOverride ?? savedSchedule?.custom_activity_name ?? "";
  const durationMinutes =
    durationMinutesOverride ?? String(restoredDuration);
  const plannedDate =
    plannedDateOverride ??
    savedSchedule?.scheduled_date ??
    new Date().toLocaleDateString("en-CA");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const numericDuration = durationMinutes.trim() === ""
    ? Number.NaN
    : Number(durationMinutes);
  const inputError =
    activity === "custom" && !customActivityName.trim()
      ? "Enter a name for your custom activity."
      : activity === "custom" && !customActivitySetting
        ? "Choose whether this custom activity is indoors or outdoors."
        : activity === "custom" && !customActivityIntensity
          ? "Choose the intensity of this custom activity."
          : !Number.isFinite(numericDuration) ||
              numericDuration <= 0 ||
              numericDuration > MAX_ACTIVITY_DURATION_MINUTES
            ? `Enter a positive duration up to ${MAX_ACTIVITY_DURATION_MINUTES} minutes.`
            : "";
  const visibleError = inputError || error;
  useEffect(() => {
    onSelectionChange?.({
      activity,
      customActivityName,
      customActivityIntensity,
      customActivitySetting,
      durationMinutes: numericDuration,
      plannedDate,
      inputError,
    });
  }, [
    activity,
    customActivityName,
    customActivityIntensity,
    customActivitySetting,
    inputError,
    numericDuration,
    onSelectionChange,
    plannedDate,
  ]);
  useEffect(() => {
    if (
      airQualityLocationLoading ||
      healthProfileLoading ||
      activityPreferencesLoading
    ) return undefined;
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
          activity === "custom" ? customActivityName.trim() : undefined,
          plannedDate,
          undefined,
          activity === "custom" ? customActivityIntensity : undefined,
          activity === "custom" ? customActivitySetting : undefined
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
    activityPreferencesLoading,
    airQualityLocationLoading,
    customActivityName,
    customActivityIntensity,
    customActivitySetting,
    durationMinutes,
    healthProfileLoading,
    inputError,
    numericDuration,
    plannedDate,
    selectedLocation,
  ]);

  return (
    <section
      className={`recommendations-section ${compact ? "recommendations-compact" : ""}`}
      id="recommendations"
    >
      <div className="recommendation-selector">
        <div className="recommendation-field">
          <label htmlFor="activity">Select your activity</label>
          <select
            id="activity"
            value={activity}
            onChange={(event) => {
              if (event.target.value === "custom" && activity !== "custom") {
                setCustomActivityIntensity("");
                setCustomActivitySetting("");
              }
              setActivityOverride(event.target.value);
            }}
          >
            <option value="walking">Walking</option>
            <option value="running">Running</option>
            <option value="cycling">Cycling</option>
            <option value="jogging">Jogging</option>
            <option value="outdoor_work">Outdoor Exercise</option>
            <option value="indoor">Indoor Activities</option>
            <option value="custom">Other / Custom Activity</option>
          </select>
        </div>

        {activity === "custom" && (
          <div className="recommendation-field">
            <label htmlFor="custom-activity-name">Activity name</label>
            <input
              id="custom-activity-name"
              className="recommendation-input"
              type="text"
              value={customActivityName}
              maxLength={80}
              placeholder="e.g. Gardening or walking the dog"
              onChange={(event) => {
                setCustomActivityNameOverride(event.target.value);
                setCustomActivityIntensity("");
                setCustomActivitySetting("");
              }}
            />
          </div>
        )}

        {activity === "custom" && (
          <>
            <div className="recommendation-field">
              <label htmlFor="custom-activity-setting">Activity setting</label>
              <select
                id="custom-activity-setting"
                value={customActivitySetting}
                onChange={(event) => setCustomActivitySetting(event.target.value)}
              >
                <option value="">Choose setting</option>
                <option value="outdoor">Outdoors</option>
                <option value="indoor">Indoors</option>
              </select>
            </div>
            <div className="recommendation-field">
              <label htmlFor="custom-activity-intensity">Activity intensity</label>
              <select
                id="custom-activity-intensity"
                value={customActivityIntensity}
                onChange={(event) => setCustomActivityIntensity(event.target.value)}
              >
                <option value="">Choose intensity</option>
                <option value="light">Light</option>
                <option value="moderate">Moderate</option>
                <option value="vigorous">Vigorous</option>
              </select>
            </div>
          </>
        )}

        <div className="recommendation-field">
          <label htmlFor="recommendation-duration">
            Planned activity duration (min)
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
            onChange={(event) =>
              setDurationMinutesOverride(event.target.value)
            }
          />
          <span className="recommendation-duration-hint">
            Any positive duration up to {MAX_ACTIVITY_DURATION_MINUTES} minutes.
          </span>
        </div>
        <div className="recommendation-field">
          <label htmlFor="recommendation-date">Planned date</label>
          <input
            id="recommendation-date"
            className="recommendation-input"
            type="date"
            value={plannedDate}
            onChange={(event) => setPlannedDateOverride(event.target.value)}
          />
        </div>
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
                      jogging: "Jogging",
                      outdoor_work: "Outdoor Exercise",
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

            <p>
              <strong>Activity-specific assessment:</strong>{" "}
              {data.activity_suggestion}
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
