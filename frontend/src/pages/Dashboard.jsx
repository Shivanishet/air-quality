import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bell,
  Bot,
  CalendarClock,
  CloudSun,
  HeartPulse,
  History,
  LayoutDashboard,
  MapPin,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  TrendingUp,
  Wind,
} from "lucide-react";

import AQIBadge from "../components/ui/AQIBadge";
import ErrorState from "../components/ui/ErrorState";
import LoadingState from "../components/ui/LoadingState";
import PollutantCards from "../components/PollutantCards";
import ForecastChart from "../components/ForecastChart";
import AQIChart from "../components/AQIChart";
import { NAV_ITEMS } from "../navigation";
import { getAqiMeta } from "../utils/aqi";
import {
  getCurrentAQI,
  getForecast,
  getHistory,
  getPollutionTrends,
} from "../services/api";

const ICONS = {
  LayoutDashboard,
  Wind,
  CloudSun,
  History,
  TrendingUp,
  HeartPulse,
  CalendarClock,
  Shield,
  SlidersHorizontal,
  MapPin,
  Bell,
  Bot,
};

function Dashboard() {
  const [current, setCurrent] = useState(null);
  const [forecast, setForecast] = useState([]);
  const [history, setHistory] = useState([]);
  const [trends, setTrends] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [error, setError] = useState("");

  const loadDashboard = async () => {
    try {
      setLoading(true);
      setError("");

      const [currentRes, forecastRes, historyRes, trendsRes] =
        await Promise.all([
          getCurrentAQI(),
          getForecast(),
          getHistory("2026-11-01", "2026-11-02"),
          getPollutionTrends("2026-10-01", "2026-11-02"),
        ]);

      setCurrent(currentRes.data);
      setForecast(forecastRes.data.forecast || []);
      setHistory(historyRes.data.history || []);
      setTrends(trendsRes.data);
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
    loadDashboard();
  }, []);

  const refreshData = async () => {
    try {
      setRefreshing(true);
      setError("");

      const [currentRes, forecastRes] = await Promise.all([
        getCurrentAQI(),
        getForecast(),
      ]);

      setCurrent(currentRes.data);
      setForecast(forecastRes.data.forecast || []);
      setLastUpdated(new Date());
    } catch (err) {
      console.error("Refresh error:", err);
      setError("Unable to refresh air quality data.");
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

  const alertPreview =
    aqi == null
      ? "Waiting for live AQI."
      : Number(aqi) > 100
        ? "Elevated pollution — open alerts for personalized guidance."
        : "No critical AQI alert right now.";

  if (loading) {
    return <LoadingState message="Loading AIGuard overview..." />;
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Air quality overview</h1>
          <p>
            Monitor Bengaluru conditions and jump into forecasting, exposure,
            and health-aware planning tools.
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
            <h3>Historical AQI</h3>
            <Link className="btn-secondary" to="/historical-data">
              View Details
            </Link>
          </div>
          <p className="meta-row">
            Preview window: 1–2 Nov 2026 · {history.length} records
          </p>
          <AQIChart data={history} compact />
        </div>
      </div>

      <div className="stat-grid" style={{ marginBottom: 18 }}>
        <div className="stat-card">
          <span>Current status</span>
          <strong>{current?.category || meta.label}</strong>
          <small>{current?.recommendation || "Refresh to load guidance."}</small>
        </div>
        <div className="stat-card">
          <span>Recent pollution alerts</span>
          <strong>{Number(aqi) > 100 ? "Attention" : "Stable"}</strong>
          <small>{alertPreview}</small>
          <Link to="/alerts" className="btn-ghost" style={{ marginTop: 10 }}>
            View Details
          </Link>
        </div>
        <div className="stat-card">
          <span>Pollution trend</span>
          <strong>
            {trends?.summary?.trend_direction
              ? trends.summary.trend_direction
              : "--"}
          </strong>
          <small>
            Average AQI {trends?.summary?.average_aqi ?? "--"} over the selected
            history window.
          </small>
          <Link
            to="/pollution-trends"
            className="btn-ghost"
            style={{ marginTop: 10 }}
          >
            View Details
          </Link>
        </div>
        <div className="stat-card">
          <span>AI assistant</span>
          <strong>Ask AIGuard</strong>
          <small>Questions about AQI, pollutants, and health effects.</small>
          <Link to="/assistant" className="btn-ghost" style={{ marginTop: 10 }}>
            View Details
          </Link>
        </div>
      </div>

      <h2 className="section-title">Explore the platform</h2>
      <div className="feature-grid">
        {NAV_ITEMS.filter((item) => item.to !== "/dashboard").map((item) => {
          const Icon = ICONS[item.icon];
          return (
            <Link key={item.to} to={item.to} className="feature-card">
              <div className="feature-icon">
                <Icon size={18} />
              </div>
              <h3>{item.label}</h3>
              <p>{item.description}</p>
              <span>View Details →</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export default Dashboard;
