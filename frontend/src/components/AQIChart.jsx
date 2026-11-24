import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

function AQIChart({ data = [], compact = false }) {
  return (
    <div className="chart-card">
      {!compact && <h3>Historical AQI</h3>}

      <ResponsiveContainer width="100%" height={compact ? 220 : 300}>
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
          <XAxis dataKey="timestamp" />
          <YAxis />
          <Tooltip />
          <Line
            type="monotone"
            dataKey="us_aqi"
            stroke="#16A34A"
            strokeWidth={2}
            dot={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export default AQIChart;