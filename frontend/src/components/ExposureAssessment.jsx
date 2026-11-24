
import { useState } from "react";
import { calculateExposure } from "../services/api";

function ExposureAssessment() {
  const [duration, setDuration] = useState(30);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleCalculate = async () => {
    if (!duration || Number(duration) <= 0 || Number(duration) > 1440) {
      setError("Enter a duration between 1 and 1440 minutes.");
      return;
    }

    try {
      setLoading(true);
      setError("");
      setResult(null);

      const response = await calculateExposure(Number(duration));
      setResult(response.data);
    } catch (err) {
      setError(
        err.response?.data?.error || "Unable to calculate exposure."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="exposure-section">
      <p>
        Estimate concentration-time indicators using the latest
        measured PM2.5 and PM10 levels.
      </p>

      <label htmlFor="exposure-duration">
        Activity duration (minutes)
      </label>

      <input
        id="exposure-duration"
        type="number"
        min="1"
        max="1440"
        value={duration}
        onChange={(e) => setDuration(e.target.value)}
      />

      <button onClick={handleCalculate} disabled={loading}>
        {loading ? "Calculating..." : "Calculate Exposure"}
      </button>

      {error && <p className="error-message">{error}</p>}

      {result && (
        <div className="exposure-results">
          <h3>Exposure Assessment</h3>
          <p>Location: {result.city}</p>
          <p>Duration: {result.duration_minutes} minutes</p>
          <p>Measured at: {result.timestamp}</p>

          <div className="exposure-cards">
            {Object.entries(result.pollutants).map(([key, value]) => (
              <div className="exposure-card" key={key}>
                <h4>{key.toUpperCase()}</h4>
                <p>
                  Concentration: {value.concentration} µg/m³
                </p>
                <h3>{value.exposure_indicator} µg·h/m³</h3>
                <small>Concentration-time indicator</small>
              </div>
            ))}
          </div>

          <p className="exposure-note">{result.interpretation}</p>
        </div>
      )}
    </section>
  );
}

export default ExposureAssessment;
