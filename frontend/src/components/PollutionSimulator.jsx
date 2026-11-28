
import { useState } from "react";
import {
  calculateEstimatedExposure,
  calculateSimulatedConcentration,
  createDefaultSimulatorScenario,
  isValidActivityDuration,
  resetSimulatorScenario,
  updateSimulatorScenario,
} from "../utils/pollutionSimulator";

function PollutionSimulator({ pollutants }) {
  const [scenario, setScenario] = useState(createDefaultSimulatorScenario);

  const pm25 = Number(pollutants?.pm2_5);
  const pm10 = Number(pollutants?.pm10);

  const hasPM25 = Number.isFinite(pm25) && pollutants?.pm2_5 != null;
  const hasPM10 = Number.isFinite(pm10) && pollutants?.pm10 != null;
  const durationValid = isValidActivityDuration(scenario.durationMinutes);
  const durationHours = durationValid
    ? Number(scenario.durationMinutes) / 60
    : null;

  const simulatedPM25 = hasPM25
    ? calculateSimulatedConcentration(pm25, scenario.pm25Change)
    : null;

  const simulatedPM10 = hasPM10
    ? calculateSimulatedConcentration(pm10, scenario.pm10Change)
    : null;

  const pm25Exposure = calculateEstimatedExposure(
    simulatedPM25,
    scenario.durationMinutes
  );
  const pm10Exposure = calculateEstimatedExposure(
    simulatedPM10,
    scenario.durationMinutes
  );

  return (
    <section className="simulator-section">
      <h3>What-If Pollution Simulator</h3>

      <p>
        Current concentration is the measured baseline before your adjustment.
        Simulated concentration is the hypothetical value after applying your
        percentage change. Estimated exposure is simulated concentration
        multiplied by the selected duration in hours.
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
          step="1"
          required
          aria-invalid={!durationValid}
          value={scenario.durationMinutes}
          onChange={(e) => {
            setScenario((current) =>
              updateSimulatorScenario(current, {
                durationMinutes: e.target.value,
              })
            );
          }}
        />
      </div>

      {/* PM2.5 SIMULATION */}

      <div className="simulator-control">
        <label htmlFor="pm25-change">
          PM2.5 change: {scenario.pm25Change > 0 ? "+" : ""}
          {scenario.pm25Change}%
        </label>

        <input
          id="pm25-change"
          type="range"
          min="-50"
          max="100"
          step="5"
          value={scenario.pm25Change}
          onChange={(e) =>
            setScenario((current) =>
              updateSimulatorScenario(current, {
                pm25Change: Number(e.target.value),
              })
            )
          }
        />

        {hasPM25 ? (
          <p>
            Current concentration: {pm25.toFixed(2)} µg/m³
            <br />
            Simulated concentration: {simulatedPM25.toFixed(2)} µg/m³
          </p>
        ) : (
          <p>PM2.5 measurement unavailable.</p>
        )}
      </div>

      {/* PM10 SIMULATION */}

      <div className="simulator-control">
        <label htmlFor="pm10-change">
          PM10 change: {scenario.pm10Change > 0 ? "+" : ""}
          {scenario.pm10Change}%
        </label>

        <input
          id="pm10-change"
          type="range"
          min="-50"
          max="100"
          step="5"
          value={scenario.pm10Change}
          onChange={(e) =>
            setScenario((current) =>
              updateSimulatorScenario(current, {
                pm10Change: Number(e.target.value),
              })
            )
          }
        />

        {hasPM10 ? (
          <p>
            Current concentration: {pm10.toFixed(2)} µg/m³
            <br />
            Simulated concentration: {simulatedPM10.toFixed(2)} µg/m³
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
              <p>Current concentration: {pm25.toFixed(2)} µg/m³</p>
              <p>Simulated concentration: {simulatedPM25.toFixed(2)} µg/m³</p>
            </div>
          )}
          {hasPM10 && (
            <div className="compare-item">
              <h4>PM10 before / after</h4>
              <p>Current concentration: {pm10.toFixed(2)} µg/m³</p>
              <p>Simulated concentration: {simulatedPM10.toFixed(2)} µg/m³</p>
            </div>
          )}
        </div>
      )}

      <div className="simulator-results">
        <h4>Scenario Results</h4>

        {!durationValid ? (
          <p role="alert">
            Enter a whole-number activity duration between 1 and 1440 minutes.
          </p>
        ) : (
          <div className="simulator-cards">
            {pm25Exposure !== null && (
              <div className="simulator-card">
                <h4>PM2.5</h4>
                <p>Simulated concentration</p>
                <strong>{simulatedPM25.toFixed(2)} µg/m³</strong>
                <p>
                  Estimated exposure ({durationHours.toFixed(2)} hours)
                </p>
                <strong>{pm25Exposure.toFixed(2)} µg·h/m³</strong>
              </div>
            )}

            {pm10Exposure !== null && (
              <div className="simulator-card">
                <h4>PM10</h4>
                <p>Simulated concentration</p>
                <strong>{simulatedPM10.toFixed(2)} µg/m³</strong>
                <p>
                  Estimated exposure ({durationHours.toFixed(2)} hours)
                </p>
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
        type="button"
        className="simulator-reset"
        onClick={() => setScenario(resetSimulatorScenario())}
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
