import { useEffect, useMemo, useState } from "react";
import PageHeader from "../components/ui/PageHeader";
import ForecastChart from "../components/ForecastChart";
import StatCard from "../components/ui/StatCard";
import AQIBadge from "../components/ui/AQIBadge";
import LoadingState from "../components/ui/LoadingState";
import ErrorState from "../components/ui/ErrorState";
import EmptyState from "../components/ui/EmptyState";
import { getForecast } from "../services/api";
import { getAqiMeta, getForecastActivityGuidance } from "../utils/aqi";
import { useUserPreferences } from "../contexts/user-preferences-context";

function Forecast() {
  const [forecast, setForecast] = useState([]);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const {
    selectedLocation,
    airQualityLocationLoading,
    healthProfileLoading,
  } = useUserPreferences();

  useEffect(() => {
    if (airQualityLocationLoading || healthProfileLoading) return undefined;
    let active = true;
    const load = async () => {
      try {
        setLoading(true);
        setError("");
        const response = await getForecast(selectedLocation);
        if (!active) return;
        setForecast(response.data.forecast || []);
        setMeta(response.data);
      } catch (err) {
        if (!active) return;
        console.error("Forecast error:", err);
        setError("Unable to load the 24-hour AQI forecast.");
      } finally {
        if (active) setLoading(false);
      }
    };

    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    airQualityLocationLoading,
    healthProfileLoading,
    selectedLocation,
  ]);

  const stats = useMemo(() => {
    if (!forecast.length) return null;
    const values = forecast.map((item) => Number(item.predicted_us_aqi));
    const high = Math.max(...values);
    const low = Math.min(...values);
    return { high, low };
  }, [forecast]);

  if (loading) {
    return <LoadingState message="Loading 24-hour forecast..." />;
  }

  return (
    <div>
      <PageHeader
        title="AQI Forecast"
        description={`Hourly AQI estimates for ${selectedLocation.name}.`}
      />
      <ErrorState message={error} />
      {meta?.measurement_basis && (
        <p className="forecast-accuracy-note">
          {meta.measurement_basis} · Source: {meta.data_source || "Unavailable"} · Updated{" "}
          {meta?.last_observation
            ? new Date(meta.last_observation).toLocaleString("en-IN")
            : "time unavailable"}.
        </p>
      )}

      {stats && (
        <div className="stat-grid" style={{ marginBottom: 16 }}>
          <StatCard label="Highest predicted AQI" value={stats.high.toFixed(1)} />
          <StatCard label="Lowest predicted AQI" value={stats.low.toFixed(1)} />
          <StatCard
            label="Hours covered"
            value={meta?.forecast_hours ?? forecast.length}
          />
          <StatCard
            label="Latest reading"
            value={
              meta?.last_observation
                ? new Date(meta.last_observation).toLocaleTimeString("en-IN")
                : "--"
            }
          />
        </div>
      )}

      {forecast.length === 0 ? (
        <EmptyState message="No forecast data available." />
      ) : (
        <>
          <ForecastChart data={forecast} />

          <div className="surface-card" style={{ marginTop: 16 }}>
            <h2 style={{ marginTop: 0 }}>Activity Guidance From This Forecast</h2>
            <p>
              Based on the highest predicted AQI of{" "}
              <strong>{stats.high.toFixed(1)}</strong>{" "}
              <AQIBadge aqi={stats.high} />
            </p>
            <p>{getForecastActivityGuidance(stats.high)}</p>
          </div>

          <div className="surface-card" style={{ marginTop: 16 }}>
            <h2 style={{ marginTop: 0 }}>Hourly Predictions</h2>
            <div
              className="table-responsive"
              role="region"
              aria-label="Hourly forecast table"
              tabIndex={0}
            >
              <table className="hourly-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Predicted AQI</th>
                    <th>Category</th>
                    <th>Range low</th>
                    <th>Range high</th>
                  </tr>
                </thead>
                <tbody>
                  {forecast.map((item) => {
                    const aqi = Number(item.predicted_us_aqi);
                    return (
                      <tr key={item.forecast_time}>
                        <td>
                          {new Date(item.forecast_time).toLocaleString(
                            "en-IN",
                            {
                              hour: "2-digit",
                              minute: "2-digit",
                              day: "2-digit",
                              month: "short",
                            }
                          )}
                        </td>
                        <td>{item.predicted_us_aqi}</td>
                        <td>
                          <AQIBadge
                            aqi={aqi}
                            category={getAqiMeta(aqi).label}
                          />
                        </td>
                        <td>{item.lower_estimate}</td>
                        <td>{item.upper_estimate}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default Forecast;
