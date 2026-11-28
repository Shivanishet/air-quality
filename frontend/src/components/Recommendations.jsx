
import { useEffect, useState } from "react";
import { getHealthAwareRecommendations } from "../services/api";
import { useUserPreferences } from "../contexts/user-preferences-context";

const DEFAULT_HEALTH_PROFILE = {
  age_group: "18_60",
  respiratory_sensitivity: "none",
  activity_level: "moderate",
};

function Recommendations() {
  const [activity, setActivity] = useState("walking");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const {
    healthProfile,
    healthProfileLoading,
  } = useUserPreferences();

  const fetchRecommendations = async (selectedActivity, profile) => {
    try {
      setLoading(true);
      setError("");
      const response = await getHealthAwareRecommendations(
        selectedActivity,
        profile
      );

      setData(response.data);
    } catch (err) {
      console.error("Recommendations error:", err);
      setError(
        err.response?.data?.error ||
        "Unable to load recommendations. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (healthProfileLoading) return undefined;
    const profile = { ...DEFAULT_HEALTH_PROFILE, ...healthProfile };
    const timer = window.setTimeout(
      () => fetchRecommendations(activity, profile),
      0
    );
    return () => window.clearTimeout(timer);
  }, [activity, healthProfile, healthProfileLoading]);

  return (
    <section className="recommendations-section" id="recommendations">
      <div className="section-heading">
        <h2>Personalized Health Recommendations</h2>
        <p>
          Get activity-based suggestions according to the latest air quality
          and your saved health profile.
        </p>
      </div>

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
        </select>
      </div>

      {loading && (
        <p className="recommendation-loading">
          Loading personalized recommendations...
        </p>
      )}

      {error && (
        <p className="recommendation-error">{error}</p>
      )}

      {data && !loading && !error && (
        <div className="recommendation-content">
          <div className="recommendation-alert">
            <h3>{data.alert}</h3>

            <p>
              Current AQI: <strong>{data.current_us_aqi}</strong>
            </p>

            <p>
              Category: <strong>{data.aqi_category}</strong>
            </p>

            <p>{data.health_message}</p>
          </div>

          <div className="activity-suggestion">
            <h3>Activity Suggestion</h3>
            <p>{data.activity_suggestion}</p>
          </div>

          <div className="recommendation-list">
            <h3>Recommended Actions</h3>

            <ul>
              {data.recommendations.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          </div>

          <p className="recommendation-note">
            {data.note}
          </p>
        </div>
      )}
    </section>
  );
}

export default Recommendations;
