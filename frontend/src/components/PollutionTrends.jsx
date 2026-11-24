
import { useEffect, useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  Legend,
  LabelList,
} from "recharts";

import { getPollutionTrends } from "../services/api";

function PollutionTrends() {
  const [trends, setTrends] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [startDate, setStartDate] = useState("2026-10-01");
  const [endDate, setEndDate] = useState("2026-11-02");

  const loadTrends = async () => {
    if (!startDate || !endDate) {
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

  useEffect(() => {
    loadTrends();
  }, []);

  const pollutantLabels = {
    pm2_5: "PM2.5",
    pm10: "PM10",
    carbon_monoxide: "CO",
    nitrogen_dioxide: "NO₂",
    sulphur_dioxide: "SO₂",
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

      {!loading && trends && summary && (
        <>
          <div className="trend-summary-grid">
            <div className="trend-summary-card">
              <span>Average AQI</span>
              <h3>{summary.average_aqi}</h3>
            </div>

            <div className="trend-summary-card">
              <span>Highest AQI</span>
              <h3>{summary.highest_aqi}</h3>
            </div>

            <div className="trend-summary-card">
              <span>Lowest AQI</span>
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

            <ResponsiveContainer width="100%" height={320}>
              <LineChart data={trends.daily_trends}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11 }}
                  minTickGap={25}
                />
                <YAxis />
                <Tooltip />
                <Legend />

                <Line
                  type="monotone"
                  dataKey="average_aqi"
                  name="Average AQI"
                  stroke="#2563eb"
                  strokeWidth={2}
                  dot={false}
                />

                <Line
                  type="monotone"
                  dataKey="maximum_aqi"
                  name="Maximum AQI"
                  stroke="#dc2626"
                  strokeWidth={1.5}
                  dot={false}
                />

                <Line
                  type="monotone"
                  dataKey="minimum_aqi"
                  name="Minimum AQI"
                  stroke="#16a34a"
                  strokeWidth={1.5}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          {/* AVERAGE POLLUTANT CONCENTRATIONS */}

          <div className="chart-card pollutant-trend-chart">
            <h3>Average Pollutant Concentrations</h3>

            <p className="pollutant-chart-description">
              Average concentration of each pollutant during the selected period.
            </p>

            {pollutantData.length > 0 ? (
              <ResponsiveContainer
                width="100%"
                height={340}
              >
                <BarChart
                  data={pollutantData}
                  layout="vertical"
                  margin={{
                    top: 10,
                    right: 45,
                    left: 15,
                    bottom: 10,
                  }}
                  barCategoryGap="25%"
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    horizontal={false}
                  />

                  <XAxis
                    type="number"
                    tick={{ fontSize: 11 }}
                    label={{
                      value: "Average concentration (µg/m³)",
                      position: "insideBottom",
                      offset: -5,
                      fontSize: 12,
                    }}
                  />

                  <YAxis
                    type="category"
                    dataKey="pollutant"
                    width={75}
                    tick={{ fontSize: 13 }}
                  />

                  <Tooltip
                    formatter={(value) => [
                      `${Number(value).toFixed(2)} µg/m³`,
                      "Average concentration",
                    ]}
                  />

                  <Bar
                    dataKey="concentration"
                    name="Average concentration"
                    fill="#0d9488"
                    radius={[0, 6, 6, 0]}
                    barSize={25}
                  >
                    <LabelList
                      dataKey="concentration"
                      position="right"
                      formatter={(value) =>
                        Number(value).toFixed(2)
                      }
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        fill: "currentColor",
                      }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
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
