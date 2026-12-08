import { useState } from "react";
import {
  calculateEstimatedExposure,
  calculateSimulatedConcentration,
  createDefaultSimulatorScenario,
  getActualConcentrations,
  isValidActivityDuration,
  resetSimulatorScenario,
  updateSimulatorScenario,
} from "../utils/pollutionSimulator";

const ADJUSTMENT_MIN = -50;
const ADJUSTMENT_MAX = 100;
const ADJUSTMENT_STEP = 5;

function formatAdjustment(change) {
  return `${change > 0 ? "+" : change < 0 ? "−" : ""}${change}%`;
}

function formatTimestamp(value) {
  if (!value) return "Unavailable";

  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unavailable"
    : date.toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
      });
}

function formatConcentration(value, type) {
  return value == null
    ? `${type} concentration unavailable`
    : `${value.toFixed(2)} µg/m³`;
}

function formatExposure(value) {
  return Number.isFinite(value)
    ? `${value.toFixed(2)} µg·h/m³`
    : "Unavailable";
}

function getChangeSummary(actual, simulated) {
  if (actual == null || simulated == null) {
    return {
      difference: null,
      percent: null,
      type: "unavailable",
      text: "Change unavailable until Actual concentration data is available.",
      badge: "Change unavailable",
    };
  }

  const difference = simulated - actual;
  if (Math.abs(difference) < 0.000001) {
    return {
      difference: 0,
      percent: 0,
      type: "unchanged",
      text: "No change (0.00 µg/m³, 0%).",
      badge: "No change",
    };
  }

  const increased = difference > 0;
  const amount = Math.abs(difference).toFixed(2);
  const percent = actual > 0
    ? Math.round((Math.abs(difference) / actual) * 100)
    : null;
  const direction = increased ? "Increased" : "Decreased";
  const percentage = percent == null
    ? "Percentage unavailable because Actual concentration is zero."
    : `${increased ? "+" : "−"}${percent}%`;

  return {
    difference,
    percent,
    type: increased ? "increase" : "decrease",
    text: percent == null
      ? `${direction} by ${amount} µg/m³. ${percentage}`
      : `${direction} by ${amount} µg/m³ (${percentage}).`,
    badge: percent == null
      ? `${direction} ${amount} µg/m³`
      : `${direction} ${amount} µg/m³ (${percentage})`,
  };
}

function PollutantValueCard({ label, value, type, change }) {
  const unavailable = value == null;

  return (
    <article className={`simulator-value-card${unavailable ? " is-unavailable" : ""}`}>
      <span>{label}</span>
      <strong>{formatConcentration(value, type)}</strong>
      {change && (
        <p className={`simulator-value-change ${change.type}`}>
          {change.text}
        </p>
      )}
    </article>
  );
}

function PollutantScenario({ label, actual, simulated, durationMinutes }) {
  const change = getChangeSummary(actual, simulated);
  const scaleMax = Math.max(actual ?? 0, simulated ?? 0, 1);
  const actualWidth = actual == null ? 0 : (actual / scaleMax) * 100;
  const simulatedWidth = simulated == null
    ? 0
    : (simulated / scaleMax) * 100;
  const actualExposure = calculateEstimatedExposure(actual, durationMinutes);
  const simulatedExposure = calculateEstimatedExposure(
    simulated,
    durationMinutes
  );
  const comparisonLabel = `${label} concentrations. Actual: ${
    actual == null ? "unavailable" : `${actual.toFixed(2)} micrograms per cubic meter`
  }. Simulated: ${
    simulated == null ? "unavailable" : `${simulated.toFixed(2)} micrograms per cubic meter`
  }. Each pollutant uses its own chart scale.`;

  return (
    <article className="simulator-card">
      <div className="simulator-result-heading">
        <h4>{label}</h4>
        <span className={`simulator-change-pill ${change.type}`}>
          {change.badge}
        </span>
      </div>

      {actual == null || simulated == null ? (
        <p className="simulator-chart-unavailable" role="status">
          Comparison chart unavailable because concentration data is missing.
        </p>
      ) : (
        <div
          className="simulator-comparison-chart"
          role="img"
          aria-label={comparisonLabel}
        >
          <div className="simulator-chart-axis">
            <span>0</span>
            <span>{scaleMax.toFixed(2)} µg/m³</span>
          </div>
          <div className="simulator-chart-row">
            <span>Actual</span>
            <div className="simulator-chart-track">
              <div
                className={`simulator-chart-bar actual${actual === 0 ? " zero" : ""}`}
                style={{ width: `${actualWidth}%` }}
              />
            </div>
            <strong>{actual.toFixed(2)} µg/m³</strong>
          </div>
          <div className="simulator-chart-row">
            <span>Simulated</span>
            <div className="simulator-chart-track">
              <div
                className={`simulator-chart-bar simulated ${change.type}${simulated === 0 ? " zero" : ""}`}
                style={{ width: `${simulatedWidth}%` }}
              />
            </div>
            <strong>{simulated.toFixed(2)} µg/m³</strong>
          </div>
        </div>
      )}

      <div className="simulator-exposure-comparison">
        <p>Estimated concentration-time for {durationMinutes} min</p>
        <div>
          <span>Actual</span>
          <strong>{formatExposure(actualExposure)}</strong>
        </div>
        <div>
          <span>Simulated</span>
          <strong>{formatExposure(simulatedExposure)}</strong>
        </div>
      </div>
    </article>
  );
}

function PollutionSimulator({ pollutants, lastUpdated }) {
  const [scenario, setScenario] = useState(createDefaultSimulatorScenario);
  const { pm25: actualPM25, pm10: actualPM10 } =
    getActualConcentrations(pollutants);
  const durationValid = isValidActivityDuration(scenario.durationMinutes);
  const durationMinutes = durationValid
    ? Number(scenario.durationMinutes)
    : null;
  const durationHours = durationValid ? durationMinutes / 60 : null;
  const simulatedPM25 = actualPM25 == null
    ? null
    : calculateSimulatedConcentration(actualPM25, scenario.pm25Change);
  const simulatedPM10 = actualPM10 == null
    ? null
    : calculateSimulatedConcentration(actualPM10, scenario.pm10Change);
  const pm25Change = getChangeSummary(actualPM25, simulatedPM25);
  const pm10Change = getChangeSummary(actualPM10, simulatedPM10);

  const changeAdjustment = (key, amount) => {
    setScenario((current) =>
      updateSimulatorScenario(current, {
        [key]: Math.max(
          ADJUSTMENT_MIN,
          Math.min(ADJUSTMENT_MAX, current[key] + amount)
        ),
      })
    );
  };

  const adjustmentControl = (key, label, pollutant, value) => (
    <div className="simulator-adjustment-control">
      <div className="simulator-control-heading">
        <label htmlFor={`${key}-change`}>{label}</label>
        <output htmlFor={`${key}-change`}>{formatAdjustment(value)}</output>
      </div>
      <div className="simulator-adjustment-input">
        <button
          type="button"
          aria-label={`Decrease ${label} by ${ADJUSTMENT_STEP} percent`}
          onClick={() => changeAdjustment(key, -ADJUSTMENT_STEP)}
          disabled={value <= ADJUSTMENT_MIN}
        >
          −5%
        </button>
        <input
          id={`${key}-change`}
          type="range"
          min={ADJUSTMENT_MIN}
          max={ADJUSTMENT_MAX}
          step={ADJUSTMENT_STEP}
          value={value}
          onChange={(event) =>
            setScenario((current) =>
              updateSimulatorScenario(current, {
                [key]: Number(event.target.value),
              })
            )
          }
        />
        <button
          type="button"
          aria-label={`Increase ${label} by ${ADJUSTMENT_STEP} percent`}
          onClick={() => changeAdjustment(key, ADJUSTMENT_STEP)}
          disabled={value >= ADJUSTMENT_MAX}
        >
          +5%
        </button>
      </div>
      <small>Changes only the Simulated {pollutant} concentration.</small>
    </div>
  );

  return (
    <section className="simulator-section">
      <header className="simulator-heading">
        <div>
          <h2>Pollution Scenario</h2>
          <p>
            Actual shows the latest estimated pollution levels at your selected
            location. Simulated shows how those levels could change when you
            adjust the pollution settings.
          </p>
        </div>
        <button
          type="button"
          className="simulator-reset"
          onClick={() => setScenario(resetSimulatorScenario())}
        >
          Reset
        </button>
      </header>

      <div className="simulator-control">
        <label htmlFor="sim-duration">Exposure duration (minutes)</label>
        <input
          id="sim-duration"
          type="number"
          min="1"
          max="1440"
          step="1"
          required
          aria-invalid={!durationValid}
          value={scenario.durationMinutes}
          onChange={(event) => {
            setScenario((current) =>
              updateSimulatorScenario(current, {
                durationMinutes: event.target.value,
              })
            );
          }}
        />
        <small>
          Duration changes the concentration-time estimate, not the
          concentration.
        </small>
      </div>

      <div className="simulator-adjustments">
        {adjustmentControl(
          "pm25Change",
          "PM2.5 adjustment",
          "PM2.5",
          scenario.pm25Change
        )}
        {adjustmentControl(
          "pm10Change",
          "PM10 adjustment",
          "PM10",
          scenario.pm10Change
        )}
      </div>

      <div className="simulator-value-sections">
        <section
          className="simulator-value-section simulator-actual-section"
          aria-labelledby="simulator-actual-heading"
        >
          <header className="simulator-value-section-heading">
            <div>
              <h3 id="simulator-actual-heading">Actual</h3>
              <p>
                Latest estimated pollutant concentrations for your selected
                location.
              </p>
            </div>
            <small className="simulator-last-updated">
              Last updated {formatTimestamp(lastUpdated)}
            </small>
          </header>
          <div className="simulator-value-grid">
            <PollutantValueCard
              label="PM2.5"
              value={actualPM25}
              type="Actual"
            />
            <PollutantValueCard
              label="PM10"
              value={actualPM10}
              type="Actual"
            />
          </div>
        </section>

        <section
          className="simulator-value-section simulator-simulated-section"
          aria-labelledby="simulator-simulated-heading"
        >
          <header className="simulator-value-section-heading">
            <div>
              <h3 id="simulator-simulated-heading">Simulated</h3>
              <p>
                Estimated concentrations after applying your changes. These are
                hypothetical, not actual outdoor measurements.
              </p>
            </div>
          </header>
          <div className="simulator-value-grid">
            <PollutantValueCard
              label="PM2.5"
              value={simulatedPM25}
              type="Simulated"
              change={pm25Change}
            />
            <PollutantValueCard
              label="PM10"
              value={simulatedPM10}
              type="Simulated"
              change={pm10Change}
            />
          </div>
        </section>
      </div>

      <div className="simulator-results">
        <h3>Concentration comparison</h3>
        <p className="simulator-results-summary">
          Each pollutant has its own chart scale; bar lengths compare Actual
          and Simulated within that pollutant only.
        </p>

        {!durationValid ? (
          <p role="alert">
            Enter a whole-number duration between 1 and 1440 minutes.
          </p>
        ) : (
          <div className="simulator-cards">
            <PollutantScenario
              label="PM2.5"
              actual={actualPM25}
              simulated={simulatedPM25}
              durationMinutes={durationMinutes}
            />
            <PollutantScenario
              label="PM10"
              actual={actualPM10}
              simulated={simulatedPM10}
              durationMinutes={durationMinutes}
            />
          </div>
        )}
      </div>

      {durationValid && durationHours != null && (
        <p className="simulator-note">
          Concentration × duration estimate for {durationHours.toFixed(2)} h;
          not an inhaled-dose or health-risk calculation.
        </p>
      )}
    </section>
  );
}

export default PollutionSimulator;
