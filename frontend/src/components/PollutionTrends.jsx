
import { useCallback, useEffect, useRef, useState } from "react";

import { getPollutionTrends, getRelevantPollutants } from "../services/api";
import LineSeriesChart from "./ui/LineSeriesChart";
import ValueBarChart from "./ui/ValueBarChart";
import EmptyState from "./ui/EmptyState";
import { useUserPreferences } from "../contexts/user-preferences-context";

function PollutionTrends() {
  const [trends, setTrends] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [relevantPollutants, setRelevantPollutants] = useState([]);
  const [relevanceError, setRelevanceError] = useState("");

  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const requestId = useRef(0);
  const {
    selectedLocation,
    airQualityLocationLoading,
    healthProfileLoading,
  } = useUserPreferences();

  const loadTrends = useCallback(async () => {
    const currentRequestId = ++requestId.current;
    if ((startDate && !endDate) || (!startDate && endDate)) {
      setError("Please select both dates.");
      return;
    }

    if (startDate > endDate) {
      setError("Start date cannot be after end date.");
      return;
    }

    try {
      setLoading(true);
      setError("");

      const response = await getPollutionTrends(
        startDate,
        endDate,
        selectedLocation
      );

      if (currentRequestId === requestId.current) setTrends(response.data);
    } catch (err) {
      if (currentRequestId !== requestId.current) return;
      console.error("Pollution trends error:", err);
      setError(
        err.response?.data?.error ||
        "Unable to load pollution trends."
      );
    } finally {
      if (currentRequestId === requestId.current) setLoading(false);
    }
  }, [endDate, selectedLocation, startDate]);

  useEffect(() => {
    if (airQualityLocationLoading || healthProfileLoading) return undefined;
    const timer = window.setTimeout(() => { void loadTrends(); }, 0);
    return () => {
      window.clearTimeout(timer);
      requestId.current += 1;
    };
  }, [
    airQualityLocationLoading,
    healthProfileLoading,
    loadTrends,
  ]);

  useEffect(() => {
    let active = true;
    getRelevantPollutants()
      .then((response) => {
        if (active) setRelevantPollutants(response.data.pollutants || []);
      })
      .catch((requestError) => {
        if (!active) return;
        console.error("Could not load profile-relevant pollutant guidance:", requestError);
        setRelevanceError(
          requestError.response?.data?.error ||
            "Profile-relevant pollutant highlights are unavailable."
        );
      });
    return () => { active = false; };
  }, []);

  const pollutantLabels = {
    pm2_5: "Fine particulate matter (PM2.5)",
    pm10: "Coarse particulate matter (PM10)",
    carbon_monoxide: "Carbon monoxide",
    nitrogen_dioxide: "Nitrogen dioxide",
    sulphur_dioxide: "Sulphur dioxide",
    ozone: "Ozone",
  };

  const pollutantData = trends
    ? Object.entries(trends.pollutant_averages).map(
        ([key, value]) => ({
          pollutant: pollutantLabels[key] || key,
          concentration: Number(value),
        })
      ).filter((item) => Number.isFinite(item.concentration))
    : [];

  const summary = trends?.summary;
  const hasHistoricalObservations =
    (trends?.daily_trends?.length || 0) > 0;

  return (
    <section className="pollution-trends-section">
      {trends && (
        <p className="trend-data-note">
          {trends.data_source}. {trends.measurement_basis}
          {trends.data_window ? ` ${trends.data_window}` : ""}
        </p>
      )}

      <div className="trend-date-filter">
        <div>
          <label htmlFor="trends-start-date">Start date</label>
          <input
            id="trends-start-date"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </div>

        <div>
          <label htmlFor="trends-end-date">End date</label>
          <input
            id="trends-end-date"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </div>

        <button type="button" onClick={loadTrends} disabled={loading}>
          {loading ? "Analyzing..." : "Analyze Trends"}
        </button>
      </div>

      {error && <p className="error-message">{error}</p>}

      {loading && (
        <p className="loading-message">
          Analyzing historical pollution data...
        </p>
      )}

      {!loading && !error && trends && !hasHistoricalObservations && (
        <EmptyState message="No historical AQI observations exist for the selected date range." />
      )}

      {!loading && hasHistoricalObservations && summary && (
        <>
          <div className="trend-summary-grid">
            <div className="trend-summary-card">
              <span>Average AQI</span>
              <h3>{summary.average_aqi}</h3>
            </div>

            <div className="trend-summary-card">
              <span>Maximum AQI</span>
              <h3>{summary.highest_aqi}</h3>
            </div>

            <div className="trend-summary-card">
              <span>Minimum AQI</span>
              <h3>{summary.lowest_aqi}</h3>
            </div>

            <div className="trend-summary-card">
              <span>Total Readings</span>
              <h3>{summary.total_readings.toLocaleString()}</h3>
            </div>
          </div>

          <div className="trend-direction-card">
            <div>
              <span>Overall Pollution Trend</span>
              <h3>
                {summary.trend_direction === "increasing"
                  ? "Pollution Is Increasing"
                  : summary.trend_direction === "decreasing"
                  ? "Pollution Is Decreasing"
                  : "Pollution Is Relatively Stable"}
              </h3>
            </div>

            <p>
              {summary.trend_change > 0 ? "+" : ""}
              {summary.trend_change} AQI points
            </p>
          </div>

          <div className="trend-highlights-grid">
            <div className="trend-highlight-card">
              <span>Highest Pollution Day</span>
              <h3>{summary.highest_pollution_day.date}</h3>
              <p>
                Average AQI:{" "}
                {summary.highest_pollution_day.average_aqi}
              </p>
            </div>

            <div className="trend-highlight-card">
              <span>Lowest Pollution Day</span>
              <h3>{summary.lowest_pollution_day.date}</h3>
              <p>
                Average AQI:{" "}
                {summary.lowest_pollution_day.average_aqi}
              </p>
            </div>
          </div>

          <div className="chart-card pollution-trend-chart">
            <h2>Daily AQI Trend</h2>
            <LineSeriesChart
              data={trends.daily_trends}
              xKey="date"
              formatX={(date) =>
                new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                })
              }
              ariaLabel="Daily average, maximum, and minimum AQI trend"
              series={[
                {
                  dataKey: "average_aqi",
                  name: "Average AQI",
                  color: "var(--trend-series-average)",
                },
                {
                  dataKey: "maximum_aqi",
                  name: "Maximum AQI",
                  color: "var(--trend-series-maximum)",
                },
                {
                  dataKey: "minimum_aqi",
                  name: "Minimum AQI",
                  color: "var(--trend-series-minimum)",
                },
              ]}
            />
          </div>

          {/* AVERAGE POLLUTANT CONCENTRATIONS */}

          <div className="chart-card pollutant-trend-chart">
            <h2>Average Pollutant Concentrations</h2>

            <details className="pollutant-chart-details">
              <summary>How to read these averages</summary>
              <p className="pollutant-chart-description">
                These are period averages. Severity labels are omitted because
                pollutant-specific averaging periods are unavailable.
              </p>
              {relevantPollutants.length > 0 && (
                <p className="pollutant-chart-description">
                  Profile-relevant pollutants:{" "}
                  {relevantPollutants.map((key) => pollutantLabels[key] || key).join(", ")}.
                  This does not predict an individual response.
                </p>
              )}
            </details>
            {relevanceError && (
              <p className="error-message" role="alert">{relevanceError}</p>
            )}

            {pollutantData.length > 0 ? (
              <ValueBarChart
                data={pollutantData.map(({ pollutant, concentration }) => ({
                  label: pollutant,
                  value: concentration,
                }))}
                ariaLabel="Average pollutant concentrations"
                unit="µg/m³"
              />
            ) : (
              <p>No pollutant concentration data available.</p>
            )}
          </div>

          <p className="trend-data-note">
            Covers {summary.total_days} days; pollutant values are period averages.
          </p>
        </>
      )}
    </section>
  );
}

export default PollutionTrends;
