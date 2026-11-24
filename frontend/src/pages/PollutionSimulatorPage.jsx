import PageHeader from "../components/ui/PageHeader";
import LoadingState from "../components/ui/LoadingState";
import ErrorState from "../components/ui/ErrorState";
import PollutionSimulator from "../components/PollutionSimulator";
import { useCurrentAQI } from "../hooks/useCurrentAQI";

function PollutionSimulatorPage() {
  const { current, loading, error } = useCurrentAQI();

  if (loading) {
    return <LoadingState message="Loading current pollutant baseline..." />;
  }

  return (
    <div>
      <PageHeader
        title="What-if pollution simulator"
        description="Adjust PM2.5 and PM10 against live measurements. This tool compares concentrations and concentration-time indicators — it does not invent a new AQI value."
      />
      <ErrorState message={error} />
      <PollutionSimulator pollutants={current?.pollutants} />
    </div>
  );
}

export default PollutionSimulatorPage;
