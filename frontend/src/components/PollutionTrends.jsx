
import { useEffect, useState } from "react";

import { getPollutionTrends } from "../services/api";
import LineSeriesChart from "./ui/LineSeriesChart";
import ValueBarChart from "./ui/ValueBarChart";
import EmptyState from "./ui/EmptyState";

function PollutionTrends() {
  const [trends, setTrends] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const loadTrends = async () => {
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
        endDate
      );

      setTrends(response.data);
    } catch (err) {
      console.error("Pollution trends error:", err);
      setError(
        err.response?.data?.error ||
        "Unable to load pollution trends."
      );
    } finally {
      setLoading(false);
    }
  };

  /* eslint-disable react-hooks/exhaustive-deps */
  useEffect(() => {
    const timer = window.setTimeout(loadTrends, 0);
    return () => window.clearTimeout(timer);
  }, []);
  /* eslint-enable react-hooks/exhaustive-deps */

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
      <div className="pollution-trends-heading">
        <div>
          <h2>Pollution Trend Analysis</h2>
          <p>
            Understand historical pollution patterns in Bengaluru.
          </p>
        </div>
      </div>

      <div className="trend-date-filter">
        <div>
          <label>Start date</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </div>

        <div>
          <label>End date</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </div>

        <button onClick={loadTrends} disabled={loading}>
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
                  ? "Pollution is increasing"
                  : summary.trend_direction === "decreasing"
                  ? "Pollution is decreasing"
                  : "Pollution is relatively stable"}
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
            <h3>Daily AQI Trend</h3>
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
                { dataKey: "average_aqi", name: "Average AQI", color: "#16A34A" },
                { dataKey: "maximum_aqi", name: "Maximum AQI", color: "#dc2626" },
                { dataKey: "minimum_aqi", name: "Minimum AQI", color: "#0F766E" },
              ]}
            />
          </div>

          {/* AVERAGE POLLUTANT CONCENTRATIONS */}

          <div className="chart-card pollutant-trend-chart">
            <h3>Average Pollutant Concentrations</h3>

            <p className="pollutant-chart-description">
              Average concentration of each pollutant during the selected period.
            </p>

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
            Based on {summary.total_readings.toLocaleString()} historical
            AQI readings across {summary.total_days} days.
            Pollutant concentrations are average values for the selected period.
          </p>
        </>
      )}
    </section>
  );
}

export default PollutionTrends;
