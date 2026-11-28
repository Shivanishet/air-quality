import { useEffect, useState } from "react";
import PageHeader from "../components/ui/PageHeader";
import DateFilter from "../components/DateFilter";
import AQIChart from "../components/AQIChart";
import LoadingState from "../components/ui/LoadingState";
import ErrorState from "../components/ui/ErrorState";
import EmptyState from "../components/ui/EmptyState";
import { getHistory } from "../services/api";

function HistoricalData() {
  const [history, setHistory] = useState([]);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [appliedRange, setAppliedRange] = useState({
    start: "All available",
    end: "latest",
  });
  const [loading, setLoading] = useState(true);
  const [filterLoading, setFilterLoading] = useState(false);
  const [error, setError] = useState("");

  const loadHistory = async (start, end, isFilter = false) => {
    if ((start && !end) || (!start && end)) {
      setError("Please select both start and end dates.");
      return;
    }

    if (start > end) {
      setError("Start date cannot be after end date.");
      return;
    }

    try {
      if (isFilter) setFilterLoading(true);
      else setLoading(true);
      setError("");

      const response = await getHistory(
        start || undefined,
        end || undefined,
        start && end ? 5000 : 100
      );
      setHistory(response.data.history || []);
      const timestamps = (response.data.history || [])
        .map((item) => item.timestamp)
        .filter(Boolean);
      setAppliedRange({
        start: start || (timestamps.length ? new Date(timestamps[0]).toISOString().slice(0, 10) : "All available"),
        end: end || (timestamps.length ? new Date(timestamps[timestamps.length - 1]).toISOString().slice(0, 10) : "latest"),
      });
    } catch (err) {
      console.error("History API error:", err);
      setError("Unable to load historical data.");
    } finally {
      setLoading(false);
      setFilterLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => loadHistory("", ""), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const values = history
    .map((item) => Number(item.us_aqi))
    .filter((value) => Number.isFinite(value));

  const summary =
    values.length > 0
      ? {
          avg: (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1),
          max: Math.max(...values).toFixed(1),
          min: Math.min(...values).toFixed(1),
        }
      : null;

  return (
    <div>
      <PageHeader
        title="Historical air quality"
        description="See how Bengaluru's air quality has changed over time. Choose dates to focus on a period."
      />

      <ErrorState message={error} />

      <DateFilter
        startDate={startDate}
        endDate={endDate}
        setStartDate={setStartDate}
        setEndDate={setEndDate}
        onApply={() => loadHistory(startDate, endDate, true)}
      />

      <p className="record-count">
        Showing {history.length} historical records for {appliedRange.start} to{" "}
        {appliedRange.end}
      </p>

      {filterLoading && (
        <p className="loading-message">Updating historical AQI data...</p>
      )}

      {loading ? (
        <LoadingState message="Loading historical AQI..." />
      ) : history.length === 0 ? (
        <EmptyState message="No historical records for this date range." />
      ) : (
        <>
          {summary && (
            <div className="stat-grid" style={{ margin: "16px 0" }}>
              <div className="stat-card">
                <span>Average AQI</span>
                <strong>{summary.avg}</strong>
              </div>
              <div className="stat-card">
                <span>Highest AQI</span>
                <strong>{summary.max}</strong>
              </div>
              <div className="stat-card">
                <span>Lowest AQI</span>
                <strong>{summary.min}</strong>
              </div>
              <div className="stat-card">
                <span>Date range</span>
                <strong style={{ fontSize: 16 }}>
                  {appliedRange.start} → {appliedRange.end}
                </strong>
              </div>
            </div>
          )}
          <AQIChart data={history} />
        </>
      )}
    </div>
  );
}

export default HistoricalData;
