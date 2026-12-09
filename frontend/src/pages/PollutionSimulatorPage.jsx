
import PageHeader from "../components/ui/PageHeader";
import LoadingState from "../components/ui/LoadingState";
import ErrorState from "../components/ui/ErrorState";
import PollutionSimulator from "../components/PollutionSimulator";
import { useCurrentAQI } from "../hooks/useCurrentAQI";

function PollutionSimulatorPage() {
  const { current, loading, error, fetchedAt } = useCurrentAQI();

  if (loading && !current) {
    return <LoadingState message="Loading current pollutant concentrations..." />;
  }

  return (
    <div>
      <PageHeader
        title="Pollution Simulator"
        description="Compare current pollutant concentrations with a simulated scenario."
      />

      <ErrorState message={error} />

      <PollutionSimulator
        pollutants={current?.pollutants}
        lastUpdated={current?.timestamp || fetchedAt}
      />
    </div>
  );
}

export default PollutionSimulatorPage;
