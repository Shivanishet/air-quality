
import { useState } from "react";

function PollutionSimulator({ pollutants }) {
  const [pm25Change, setPm25Change] = useState(0);
  const [pm10Change, setPm10Change] = useState(0);
  const [duration, setDuration] = useState(30);

  const pm25 = Number(pollutants?.pm2_5);
  const pm10 = Number(pollutants?.pm10);

  const hasPM25 = Number.isFinite(pm25) && pollutants?.pm2_5 != null;
  const hasPM10 = Number.isFinite(pm10) && pollutants?.pm10 != null;

  const calculateScenario = (concentration, change) => {
    return concentration * (1 + change / 100);
  };

  const durationHours = Number(duration) / 60;

  const simulatedPM25 = hasPM25
    ? calculateScenario(pm25, pm25Change)
    : null;

  const simulatedPM10 = hasPM10
    ? calculateScenario(pm10, pm10Change)
    : null;

  const pm25Exposure =
    simulatedPM25 !== null && durationHours > 0
      ? simulatedPM25 * durationHours
      : null;

  const pm10Exposure =
    simulatedPM10 !== null && durationHours > 0
      ? simulatedPM10 * durationHours
      : null;

  return (
    <section className="simulator-section">
      <h3>What-If Pollution Simulator</h3>

      <p>
        Explore hypothetical changes in pollutant concentrations
        and see how they affect concentration-time indicators.
      </p>

      {/* ACTIVITY DURATION */}

      <div className="simulator-control">
        <label htmlFor="sim-duration">
          Activity duration (minutes)
        </label>

        <input
          id="sim-duration"
          type="number"
          min="1"
          max="1440"
          value={duration}
          onChange={(e) => {
            const value = e.target.value;
            if (value === "") {
              setDuration("");
            } else {
              setDuration(Math.min(1440, Math.max(1, Number(value))));
            }
          }}
        />
      </div>

      {/* PM2.5 SIMULATION */}

      <div className="simulator-control">
        <label htmlFor="pm25-change">
          PM2.5 change: {pm25Change > 0 ? "+" : ""}
          {pm25Change}%
        </label>

        <input
          id="pm25-change"
          type="range"
          min="-50"
          max="100"
          step="5"
          value={pm25Change}
          onChange={(e) => setPm25Change(Number(e.target.value))}
        />

        {hasPM25 ? (
          <p>
            Current: {pm25.toFixed(2)} µg/m³
            <br />
            Simulated: {simulatedPM25.toFixed(2)} µg/m³
          </p>
        ) : (
          <p>PM2.5 measurement unavailable.</p>
        )}
      </div>

      {/* PM10 SIMULATION */}

      <div className="simulator-control">
        <label htmlFor="pm10-change">
          PM10 change: {pm10Change > 0 ? "+" : ""}
          {pm10Change}%
        </label>

        <input
          id="pm10-change"
          type="range"
          min="-50"
          max="100"
          step="5"
          value={pm10Change}
          onChange={(e) => setPm10Change(Number(e.target.value))}
        />

        {hasPM10 ? (
          <p>
            Current: {pm10.toFixed(2)} µg/m³
            <br />
            Simulated: {simulatedPM10.toFixed(2)} µg/m³
          </p>
        ) : (
          <p>PM10 measurement unavailable.</p>
        )}
      </div>

      {/* RESULTS */}

      {(hasPM25 || hasPM10) && (
        <div className="compare-bars" style={{ margin: "16px 0" }}>
          {hasPM25 && (
            <div className="compare-item">
              <h4>PM2.5 before / after</h4>
              <p>Current: {pm25.toFixed(2)} µg/m³</p>
              <p>Simulated: {simulatedPM25.toFixed(2)} µg/m³</p>
            </div>
          )}
          {hasPM10 && (
            <div className="compare-item">
              <h4>PM10 before / after</h4>
              <p>Current: {pm10.toFixed(2)} µg/m³</p>
              <p>Simulated: {simulatedPM10.toFixed(2)} µg/m³</p>
            </div>
          )}
        </div>
      )}

      <div className="simulator-results">
        <h4>Scenario Results</h4>

        {duration === "" || Number(duration) <= 0 ? (
          <p>Enter a valid activity duration.</p>
        ) : (
          <div className="simulator-cards">
            {pm25Exposure !== null && (
              <div className="simulator-card">
                <h4>PM2.5</h4>
                <p>Simulated concentration</p>
                <strong>{simulatedPM25.toFixed(2)} µg/m³</strong>
                <p>Concentration-time indicator</p>
                <strong>{pm25Exposure.toFixed(2)} µg·h/m³</strong>
              </div>
            )}

            {pm10Exposure !== null && (
              <div className="simulator-card">
                <h4>PM10</h4>
                <p>Simulated concentration</p>
                <strong>{simulatedPM10.toFixed(2)} µg/m³</strong>
                <p>Concentration-time indicator</p>
                <strong>{pm10Exposure.toFixed(2)} µg·h/m³</strong>
              </div>
            )}

            {!hasPM25 && !hasPM10 && (
              <p>No pollutant measurements are available.</p>
            )}
          </div>
        )}
      </div>

      <button
        className="simulator-reset"
        onClick={() => {
          setPm25Change(0);
          setPm10Change(0);
          setDuration(30);
        }}
      >
        Reset Scenario
      </button>

      <p className="simulator-note">
        This is a hypothetical calculation using current measured
        concentrations as the baseline. It is not a pollution
        prediction, inhaled dose estimate, or medical risk assessment.
      </p>
    </section>
  );
}

export default PollutionSimulator;
