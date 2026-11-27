import LineSeriesChart from "./ui/LineSeriesChart";

function AQIChart({ data = [], compact = false }) {
  const formatTime = (value) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
    });
  };

  return (
    <div className="chart-card">
      {!compact && <h3>Historical AQI</h3>}

      <LineSeriesChart
        data={data}
        xKey="timestamp"
        formatX={formatTime}
        formatY={(value) => Math.round(value)}
        ariaLabel="Historical AQI chart"
        series={[{ dataKey: "us_aqi", name: "US AQI", color: "#16A34A" }]}
      />
    </div>
  );
}

export default AQIChart;