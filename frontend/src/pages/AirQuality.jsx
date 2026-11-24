import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RefreshCw } from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import AQICard from "../components/AQICard";
import PollutantCards from "../components/PollutantCards";
import LoadingState from "../components/ui/LoadingState";
import ErrorState from "../components/ui/ErrorState";
import { useCurrentAQI } from "../hooks/useCurrentAQI";
import { POLLUTANT_ITEMS } from "../utils/aqi";

function AirQuality() {
  const { current, loading, error, reload } = useCurrentAQI();

  if (loading) {
    return <LoadingState message="Loading live air quality..." />;
  }

  const chartData = POLLUTANT_ITEMS.map((item) => ({
    name: item.name,
    value: Number(current?.pollutants?.[item.key]),
  })).filter((item) => Number.isFinite(item.value));

  return (
    <div>
      <PageHeader
        title="Live air quality"
        description="Current Bengaluru AQI, pollutant concentrations, and health implications from Open-Meteo measurements."
        actions={
          <button className="refresh-button" type="button" onClick={reload}>
            <RefreshCw size={16} />
            Refresh
          </button>
        }
      />

      <ErrorState message={error} />

      <AQICard
        aqi={current?.us_aqi}
        category={current?.category}
        healthMessage={current?.health_message}
        recommendation={current?.recommendation}
      />

      <div className="health-guidance">
        <div className="surface-card">
          <h3 style={{ marginTop: 0 }}>Health implications</h3>
          <p>{current?.health_message || "Health guidance is unavailable."}</p>
        </div>
        <div className="surface-card">
          <h3 style={{ marginTop: 0 }}>Recommended action</h3>
          <p>{current?.recommendation || "No recommendation loaded."}</p>
          <p className="meta-row">
            Measured {current?.timestamp ? new Date(current.timestamp).toLocaleString("en-IN") : "—"}
            {" · "}
            Source: {current?.data_source || "Open-Meteo"}
          </p>
        </div>
      </div>

      <h2 className="section-title">Pollutant concentrations</h2>
      <PollutantCards pollutants={current?.pollutants} />

      <div className="chart-card" style={{ marginTop: 18 }}>
        <h3>Pollutant comparison</h3>
        {chartData.length === 0 ? (
          <p>No pollutant measurements available.</p>
        ) : (
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="name" />
              <YAxis />
              <Tooltip />
              <Bar dataKey="value" name="µg/m³" fill="#0F766E" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

export default AirQuality;
