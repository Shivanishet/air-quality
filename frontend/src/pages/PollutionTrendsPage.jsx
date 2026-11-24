import PageHeader from "../components/ui/PageHeader";
import PollutionTrends from "../components/PollutionTrends";

function PollutionTrendsPage() {
  return (
    <div>
      <PageHeader
        title="Pollution trend analysis"
        description="Daily AQI direction, extremes, and average pollutant concentrations from historical readings."
      />
      <PollutionTrends />
    </div>
  );
}

export default PollutionTrendsPage;
