import { RefreshCw } from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import LoadingState from "../components/ui/LoadingState";
import ErrorState from "../components/ui/ErrorState";
import PollutionSimulator from "../components/PollutionSimulator";
import { useCurrentAQI } from "../hooks/useCurrentAQI";

function PollutionSimulatorPage() {
  const { current, loading, error, reload, fetchedAt } = useCurrentAQI();

  if (loading && !current) {
    return <LoadingState message="Loading current pollutant concentrations..." />;
  }

  return (
    <div>
      <PageHeader
        title="Pollution Simulator"
        description="Compare current pollutant concentrations with a simulated scenario."
        actions={
          <button
            type="button"
            className="refresh-button"
            onClick={() => void reload()}
            disabled={loading}
          >
            <RefreshCw
              size={16}
              className={loading ? "spinning" : ""}
              aria-hidden="true"
            />
            {loading ? "Refreshing…" : "Refresh current data"}
          </button>
        }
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
