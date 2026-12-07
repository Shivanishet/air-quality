import PageHeader from "../components/ui/PageHeader";
import LoadingState from "../components/ui/LoadingState";
import ErrorState from "../components/ui/ErrorState";
import PollutionAlerts from "../components/PollutionAlerts";
import { useCurrentAQI } from "../hooks/useCurrentAQI";

function Alerts() {
  const { current, loading, error } = useCurrentAQI();

  if (loading) {
    return <LoadingState message="Loading alert conditions..." />;
  }

  return (
    <div>
      <PageHeader
        title="Pollution Alerts"
        description="Review current air-quality alerts, notification controls, and alert history."
      />
      <ErrorState message={error} />
      {current?.measurement_basis && (
        <p className="trend-data-note">
          {current.measurement_basis} · Source: {current.data_source || "Unavailable"}.
          {current.timestamp
            ? ` Updated ${new Date(current.timestamp).toLocaleString("en-IN")}.`
            : " Update time unavailable."}
          {current.data_status === "stale" ? " Latest available data is stale." : ""}
        </p>
      )}
      <PollutionAlerts
        aqi={current?.us_aqi}
        category={current?.category}
        pollutants={current?.pollutants}
      />
    </div>
  );
}

export default Alerts;
