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
        title="Intelligent pollution alerts"
        description="Active AQI and pollutant alerts, browser notification permission, and local alert history."
      />
      <ErrorState message={error} />
      <PollutionAlerts
        aqi={current?.us_aqi}
        category={current?.category}
        pollutants={current?.pollutants}
      />
    </div>
  );
}

export default Alerts;
