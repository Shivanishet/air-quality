
import LineSeriesChart from "./ui/LineSeriesChart";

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
          The solid line is the expected AQI. Dashed lines show a possible
          lower and upper range.
        </p>
      )}

      {chartData.length === 0 ? (
        <p>No forecast data available.</p>
      ) : (
        <>
          <LineSeriesChart
            data={chartData}
            xKey="time"
            ariaLabel="24-hour AQI forecast chart"
            series={[
              { dataKey: "predicted_us_aqi", name: "Predicted AQI", color: "#16A34A" },
              { dataKey: "lower_estimate", name: "Lower estimate", color: "#0F766E", dash: "7 5" },
              { dataKey: "upper_estimate", name: "Upper estimate", color: "#EA580C", dash: "7 5" },
            ]}
          />

          {!compact && (
            <div className="forecast-spread-list">
            <h4>Example Hourly Estimates</h4>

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
                  Difference: {item.model_spread}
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
