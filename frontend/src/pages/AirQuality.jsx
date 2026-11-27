import { RefreshCw } from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import AQICard from "../components/AQICard";
import PollutantCards from "../components/PollutantCards";
import LoadingState from "../components/ui/LoadingState";
import ErrorState from "../components/ui/ErrorState";
import ValueBarChart from "../components/ui/ValueBarChart";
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
        description="Current air quality in Bengaluru, the main pollution readings, and what they may mean for your health."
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
          <h3 style={{ marginTop: 0 }}>How the air may affect health</h3>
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

      <h2 className="section-title">Pollution levels</h2>
      <PollutantCards pollutants={current?.pollutants} />

      <div className="chart-card" style={{ marginTop: 18 }}>
        <h3>Today's pollution readings</h3>
        {chartData.length === 0 ? (
          <p>No pollutant measurements available.</p>
        ) : (
          <ValueBarChart
            data={chartData.map(({ name, value }) => ({ label: name, value }))}
            ariaLabel="Today's pollutant readings"
            unit="µg/m³"
          />
        )}
      </div>
    </div>
  );
}

export default AirQuality;
