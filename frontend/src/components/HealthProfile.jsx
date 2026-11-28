
import { useState } from "react";
import { calculateHealthRisk } from "../services/api";
import { useUserPreferences } from "../contexts/user-preferences-context";

const DEFAULT_PROFILE = {
  age_group: "18_60",
  respiratory_sensitivity: "none",
  activity_level: "moderate",
  exposure_hours: 2,
};

export default function HealthProfile() {
  const {
    healthProfile: savedProfile,
    healthProfileLoading,
    healthProfileError,
    saveHealthProfile,
  } = useUserPreferences();
  const [editedProfile, setEditedProfile] = useState(null);
  const profile = editedProfile || { ...DEFAULT_PROFILE, ...savedProfile };

  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleChange = (e) => {
    const { name, value } = e.target;

    setEditedProfile((previous) => ({
      ...(previous || profile),
      ...previous,
      [name]:
        name === "exposure_hours" ? Number(value) : value,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    setLoading(true);
    setError("");
    setResult(null);

    try {
      await saveHealthProfile(profile);
      setEditedProfile(null);
      const response = await calculateHealthRisk(profile);
      setResult(response.data);
    } catch (err) {
      setError(
        err.response?.data?.error ||
          "Unable to save your profile or calculate your health risk. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  if (healthProfileLoading) {
    return <p>Loading your saved health profile...</p>;
  }

  const getRiskColor = (level) => {
    switch (level) {
      case "Low":
        return "#16a34a";
      case "Moderate":
        return "#ca8a04";
      case "High":
        return "#ea580c";
      case "Very High":
        return "#dc2626";
      default:
        return "#64748b";
    }
  };

  return (
    <section className="health-profile">
      <div className="health-profile-header">
        <h2>Personalized Health Risk Assessment</h2>
        <p>
          Understand how current air pollution may affect you
          based on your health profile and outdoor exposure.
        </p>
      </div>

      {healthProfileError && (
        <p className="health-error" role="alert">
          {healthProfileError} You can still update and save your profile.
        </p>
      )}

      <form onSubmit={handleSubmit} className="health-profile-form">
        <div className="health-form-group">
          <label htmlFor="age_group">Age Group</label>
          <select
            id="age_group"
            name="age_group"
            value={profile.age_group}
            onChange={handleChange}
          >
            <option value="under_18">Under 18</option>
            <option value="18_60">18-60</option>
            <option value="above_60">Above 60</option>
          </select>
        </div>

        <div className="health-form-group">
          <label htmlFor="respiratory_sensitivity">
            Respiratory Sensitivity
          </label>
          <select
            id="respiratory_sensitivity"
            name="respiratory_sensitivity"
            value={profile.respiratory_sensitivity}
            onChange={handleChange}
          >
            <option value="none">None</option>
            <option value="asthma">Asthma</option>
            <option value="allergies">Allergies</option>
          </select>
        </div>

        <div className="health-form-group">
          <label htmlFor="activity_level">Activity Level</label>
          <select
            id="activity_level"
            name="activity_level"
            value={profile.activity_level}
            onChange={handleChange}
          >
            <option value="low">Low</option>
            <option value="moderate">Moderate</option>
            <option value="high">High</option>
          </select>
        </div>

        <div className="health-form-group">
          <label htmlFor="exposure_hours">
            Daily Outdoor Exposure (Hours)
          </label>
          <input
            id="exposure_hours"
            name="exposure_hours"
            type="number"
            min="0"
            max="24"
            step="0.5"
            value={profile.exposure_hours}
            onChange={handleChange}
            required
          />
        </div>

        <button type="submit" disabled={loading}>
          {loading ? "Assessing Risk..." : "Calculate My Health Risk"}
        </button>
      </form>

      {error && (
        <p className="health-error" role="alert">
          {error}
        </p>
      )}

      {result && (
        <div className="health-risk-result">
          <h3>Your Personalized Risk Assessment</h3>

          <p>
            Current AQI in {result.city}:{" "}
            <strong>{result.current_aqi}</strong>
          </p>

          <div className="health-risk-score">
            <span>Risk Score</span>
            <strong>
              {result.health_risk.risk_score}/100
            </strong>
          </div>

          <div
            className="health-risk-level"
            style={{
              color: getRiskColor(result.health_risk.risk_level),
            }}
          >
            {result.health_risk.risk_level} Risk
          </div>

          <h4>Recommended Precautions</h4>

          <ul>
            {result.health_risk.precautions.map(
              (precaution, index) => (
                <li key={index}>{precaution}</li>
              )
            )}
          </ul>

          <small>
            This is an educational, rule-based estimate, not a
            medical diagnosis.
          </small>
        </div>
      )}
    </section>
  );
}
