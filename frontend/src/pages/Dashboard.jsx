import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { RefreshCw } from "lucide-react";

import AQIBadge from "../components/ui/AQIBadge";
import AIGuardChat from "../components/AIGuardChat";
import AreaMap from "../components/AreaMap";
import ErrorState from "../components/ui/ErrorState";
import LoadingState from "../components/ui/LoadingState";
import PollutantCards from "../components/PollutantCards";
import ForecastChart from "../components/ForecastChart";
import LineSeriesChart from "../components/ui/LineSeriesChart";
import { getAqiMeta } from "../utils/aqi";
import {
  getCurrentAQI,
  getForecast,
  getPollutionTrends,
} from "../services/api";

function Dashboard() {
  const [current, setCurrent] = useState(null);
  const [forecast, setForecast] = useState([]);
  const [trends, setTrends] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [error, setError] = useState("");
  const [locationContext, setLocationContext] = useState("");

  const loadDashboard = async () => {
    try {
      setLoading(true);
      setError("");

      const results = await Promise.allSettled([
        getCurrentAQI(),
        getForecast(),
        getPollutionTrends(),
      ]);
      const labels = ["live AQI", "forecast", "pollution trend analysis"];
      const failures = [];

      results.forEach((result, index) => {
        if (result.status === "rejected") {
          failures.push(labels[index]);
          return;
        }

        const { data } = result.value;
        if (index === 0) setCurrent(data);
        if (index === 1) setForecast(data.forecast || []);
        if (index === 2) setTrends(data);
      });

      if (failures.length > 0) {
        setError(`Unable to load ${failures.join(", ")}. Other dashboard data is still available.`);
      }
      setLastUpdated(new Date());
    } catch (err) {
      console.error("Dashboard API error:", err);
      setError(
        "Unable to load air quality data. Please check your backend."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(loadDashboard, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const refreshData = async () => {
    try {
      setRefreshing(true);
      setError("");

      const results = await Promise.allSettled([
        getCurrentAQI(),
        getForecast(),
      ]);

      if (results[0].status === "fulfilled") {
        setCurrent(results[0].value.data);
      }
      if (results[1].status === "fulfilled") {
        setForecast(results[1].value.data.forecast || []);
      }
      const failedRequests = results.flatMap((result, index) =>
        result.status === "rejected" ? [index === 0 ? "live AQI" : "forecast"] : []
      );
      if (failedRequests.length > 0) {
        throw new Error(`Unable to refresh ${failedRequests.join(" and ")}.`);
      }
      setLastUpdated(new Date());
    } catch (err) {
      console.error("Refresh error:", err);
      setError(err.message || "Unable to refresh air quality data.");
    } finally {
      setRefreshing(false);
    }
  };

  const aqi = current?.us_aqi;
  const meta = getAqiMeta(aqi);

  const forecastStats = useMemo(() => {
    if (!forecast.length) return null;
    const values = forecast.map((item) => Number(item.predicted_us_aqi));
    return {
      high: Math.max(...values),
      low: Math.min(...values),
    };
  }, [forecast]);

  if (loading) {
    return <LoadingState message="Loading AIGuard overview..." />;
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Air quality overview</h1>
          <p>
            See today's air quality, follow the outlook, and find simple ways
            to protect your health.
          </p>
        </div>
        <div className="dashboard-actions">
          <button
            className="refresh-button"
            onClick={refreshData}
            disabled={refreshing}
            type="button"
          >
            <RefreshCw size={17} className={refreshing ? "spinning" : ""} />
            {refreshing ? "Refreshing..." : "Refresh AQI"}
          </button>
        </div>
      </div>

      <ErrorState message={error} />

      <section className="dash-hero">
        <div className="dash-hero-inner">
          <div>
            <p className="card-label">Current Bengaluru AQI</p>
            <h2>{aqi ?? "--"}</h2>
            <AQIBadge aqi={aqi} category={current?.category || meta.label} />
            <p style={{ marginTop: 14, maxWidth: 520, opacity: 0.92 }}>
              {current?.health_message || "Live air quality is loading."}
            </p>
            <div className="meta-row" style={{ color: "rgba(255,255,255,0.8)" }}>
              {lastUpdated && (
                <span>Last updated {lastUpdated.toLocaleTimeString("en-IN")}</span>
              )}
              <span>Source: {current?.data_source || "Open-Meteo"}</span>
            </div>
          </div>
          <div className="dash-ring" style={{ borderColor: meta.ring }}>
            <span>AQI</span>
            <strong>{aqi ?? "--"}</strong>
          </div>
        </div>
      </section>

      <h2 className="section-title">Important pollutant readings</h2>
      <PollutantCards pollutants={current?.pollutants} />

      <div className="preview-grid">
        <div className="preview-card">
          <div className="preview-card-head">
            <h3>24-hour forecast</h3>
            <Link className="btn-secondary" to="/forecast">
              View Details
            </Link>
          </div>
          {forecastStats && (
            <p className="meta-row">
              <span>High {forecastStats.high.toFixed(0)}</span>
              <span>Low {forecastStats.low.toFixed(0)}</span>
            </p>
          )}
          <ForecastChart data={forecast} compact />
        </div>

        <div className="preview-card">
          <div className="preview-card-head">
            <h3>Pollution Trend Analysis</h3>
            <Link className="btn-secondary" to="/pollution-trends">
              View Analysis
            </Link>
          </div>
          <p className="meta-row">
            Historical AQI and pollutant trends ·{" "}
            {trends?.summary?.total_readings ?? 0} readings
          </p>
          <LineSeriesChart
            data={trends?.daily_trends || []}
            xKey="date"
            formatX={(date) =>
              new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", {
                day: "2-digit",
                month: "short",
              })
            }
            formatY={(value) => Math.round(value)}
            ariaLabel="Daily average, maximum, and minimum historical AQI trend"
            series={[
              { dataKey: "average_aqi", name: "Average AQI", color: "#16A34A" },
              { dataKey: "maximum_aqi", name: "Maximum AQI", color: "#dc2626" },
              { dataKey: "minimum_aqi", name: "Minimum AQI", color: "#0F766E" },
            ]}
          />
        </div>
      </div>

      <h2 className="section-title">Live location map and AI assistant</h2>
      <div className="hotspot-map-assistant">
        <AreaMap onLocationContextChange={setLocationContext} />
        <div className="map-assistant-panel">
          <h2>Ask about this location</h2>
          <p>
            Ask about local weather, air quality, health guidance, or the
            estimated drive. Live location context is included automatically.
          </p>
          <AIGuardChat compact locationContext={locationContext} />
        </div>
      </div>

    </div>
  );
}

export default Dashboard;
