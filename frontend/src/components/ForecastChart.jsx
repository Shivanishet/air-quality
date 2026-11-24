
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";

function ForecastChart({ data = [], compact = false }) {
  const chartData = data.map((item) => ({
    time: new Date(item.forecast_time).toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
    }),
    predicted_us_aqi: item.predicted_us_aqi,
    lower_estimate: item.lower_estimate,
    upper_estimate: item.upper_estimate,
    model_spread: item.model_spread,
  }));

  return (
    <div className="chart-card">
      {!compact && <h3>24-Hour AQI Forecast</h3>}

      {!compact && (
        <p className="forecast-description">
          Predicted AQI with lower and upper estimates from the model's
          individual decision trees.
        </p>
      )}

      {chartData.length === 0 ? (
        <p>No forecast data available.</p>
      ) : (
        <>
          <ResponsiveContainer width="100%" height={compact ? 220 : 320}>
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" />

              <XAxis dataKey="time" />

              <YAxis
                domain={["auto", "auto"]}
                label={{
                  value: "AQI",
                  angle: -90,
                  position: "insideLeft",
                }}
              />

              <Tooltip />
              <Legend />

              <Line
                type="monotone"
                dataKey="predicted_us_aqi"
                name="Predicted AQI"
                stroke="#16A34A"
                strokeWidth={3}
                dot={compact ? false : { r: 3 }}
                activeDot={{ r: 6 }}
              />

              <Line
                type="monotone"
                dataKey="lower_estimate"
                name="Lower Estimate"
                stroke="#0F766E"
                strokeWidth={2}
                strokeDasharray="5 5"
                dot={false}
              />

              <Line
                type="monotone"
                dataKey="upper_estimate"
                name="Upper Estimate"
                stroke="#EA580C"
                strokeWidth={2}
                strokeDasharray="5 5"
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>

          {!compact && (
            <div className="forecast-spread-list">
            <h4>Prediction Estimates</h4>

            {chartData.slice(0, 5).map((item, index) => (
              <div className="forecast-spread-row" key={index}>
                <span>{item.time}</span>

                <span>
                  AQI: {item.predicted_us_aqi}
                </span>

                <span>
                  Range: {item.lower_estimate} – {item.upper_estimate}
                </span>

                <span>
                  Spread: {item.model_spread}
                </span>
              </div>
            ))}
            </div>
          )}

          {!compact && (
            <p className="forecast-note">
              Note: These estimates represent variation among individual
              decision trees. They are not calibrated confidence intervals
              or guaranteed AQI ranges.
            </p>
          )}
        </>
      )}
    </div>
  );
}

export default ForecastChart;
