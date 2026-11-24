
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

import Navbar from "../components/Navbar";
import AQICard from "../components/AQICard";
import PollutantCards from "../components/PollutantCards";
import AQIChart from "../components/AQIChart";
import ForecastChart from "../components/ForecastChart";
import DateFilter from "../components/DateFilter";
import Recommendations from "../components/Recommendations";
import AIGuardChat from "../components/AIGuardChat";
import ExposureAssessment from "../components/ExposureAssessment";
import SmartActivityPlanner from "../components/SmartActivityPlanner";
import PollutionSimulator from "../components/PollutionSimulator";
import PollutionAlerts from "../components/PollutionAlerts";
import LocationSearch from "../components/LocationSearch";
import HealthProfile from "../components/HealthProfile";
import PollutionTrends from "../components/PollutionTrends";

import {
  getCurrentAQI,
  getForecast,
  getHistory,
} from "../services/api";

import "../styles/dashboard.css";

function Dashboard() {
  const [current, setCurrent] = useState(null);
  const [forecast, setForecast] = useState([]);
  const [history, setHistory] = useState([]);

  const [startDate, setStartDate] = useState("2026-11-01");
  const [endDate, setEndDate] = useState("2026-11-02");

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filterLoading, setFilterLoading] = useState(false);

  const [lastUpdated, setLastUpdated] = useState(null);
  const [error, setError] = useState("");

  const loadDashboard = async () => {
    try {
      setLoading(true);
      setError("");

      const [currentRes, forecastRes, historyRes] =
        await Promise.all([
          getCurrentAQI(),
          getForecast(),
          getHistory(startDate, endDate),
        ]);

      setCurrent(currentRes.data);
      setForecast(forecastRes.data.forecast || []);
      setHistory(historyRes.data.history || []);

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

  // Refresh current AQI and forecast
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

  // Apply historical date filter
  const applyDateFilter = async () => {
    if (!startDate || !endDate) {
      setError("Please select both start and end dates.");
      return;
    }

    if (startDate > endDate) {
      setError("Start date cannot be after end date.");
      return;
    }

    try {
      setFilterLoading(true);
      setError("");

      const response = await getHistory(startDate, endDate);
      setHistory(response.data.history || []);
    } catch (err) {
      console.error("History API error:", err);
      setError("Unable to load historical data.");
    } finally {
      setFilterLoading(false);
    }
  };

  if (loading) {
    return (
      <h2 className="loading">
        Loading AIGuard Dashboard...
      </h2>
    );
  }

  return (
    <div className="dashboard">
      <Navbar />

      <main className="dashboard-content">

        {/* PAGE HEADING */}

        <div className="page-heading" id="dashboard-top">
          <div>
            <h1>Air Quality Dashboard</h1>
            <p>
              Monitor and understand Bengaluru's air quality.
            </p>
          </div>

          <div className="dashboard-actions">
            <button
              className="refresh-button"
              onClick={refreshData}
              disabled={refreshing}
            >
              <RefreshCw
                size={17}
                className={refreshing ? "spinning" : ""}
              />

              {refreshing ? "Refreshing..." : "Refresh AQI"}
            </button>

            {lastUpdated && (
              <p className="last-updated">
                Last updated:{" "}
                {lastUpdated.toLocaleTimeString("en-IN")}
              </p>
            )}
          </div>
        </div>

        {error && (
          <p className="error-message">{error}</p>
        )}

        {/* CURRENT AQI */}

        <AQICard
          aqi={current?.us_aqi}
          category={current?.category}
        />

        {/* MULTI-LOCATION AIR QUALITY */}

        <h2 className="section-title" id="locations">
          Multi-Location Air Quality Monitoring
        </h2>

        <LocationSearch />

        {/* PERSONALIZED POLLUTION ALERTS */}

        <h2 className="section-title" id="alerts">
          Personalized Pollution Alerts
        </h2>

        <PollutionAlerts
          aqi={current?.us_aqi}
          category={current?.category}
          pollutants={current?.pollutants}
        />

        {/* POLLUTANTS */}

        <h2 className="section-title" id="air-quality">
          Pollutant Levels
        </h2>

        <PollutantCards pollutants={current?.pollutants} />

        {/* POLLUTION EXPOSURE ASSESSMENT */}

        <h2 className="section-title" id="exposure">
          Pollution Exposure Assessment
        </h2>

        <ExposureAssessment />

        {/* PERSONALIZED HEALTH RISK ASSESSMENT */}

        <h2 className="section-title" id="health-risk">
          Personalized Health Risk Assessment
        </h2>

        <HealthProfile />

        {/* SMART ACTIVITY-TIME PLANNER */}

        <h2 className="section-title" id="planner">
          Smart Activity-Time Planner
        </h2>

        <SmartActivityPlanner />

        {/* WHAT-IF POLLUTION SIMULATOR */}

        <h2 className="section-title" id="simulator">
          What-If Pollution Simulator
        </h2>

        <PollutionSimulator pollutants={current?.pollutants} />

        {/* AQI CHARTS */}

        <h2 className="section-title">
          Air Quality Trends
        </h2>

        <div className="charts-grid">
          <AQIChart data={history} />

          <div id="forecast">
            <ForecastChart data={forecast} />
          </div>
        </div>

        {/* HISTORICAL DATA */}

        <h2 className="section-title" id="history">
          Historical Data
        </h2>

        <DateFilter
          startDate={startDate}
          endDate={endDate}
          setStartDate={setStartDate}
          setEndDate={setEndDate}
          onApply={applyDateFilter}
        />

        {filterLoading && (
          <p className="loading-message">
            Updating historical AQI data...
          </p>
        )}

        <p className="record-count">
          Showing {history.length} historical records
        </p>

        {/* POLLUTION TREND ANALYSIS */}

        <div id="pollution-trends">
          <PollutionTrends />
        </div>

        {/* PERSONALIZED HEALTH RECOMMENDATIONS */}

        <h2
          className="section-title"
          id="recommendations"
        >
          Personalized Health Recommendations
        </h2>

        <Recommendations />

        {/* AI AIR QUALITY ASSISTANT */}

        <h2 className="section-title">
          AI Air Quality Assistant
        </h2>

        <AIGuardChat />

      </main>
    </div>
  );
}

export default Dashboard;
