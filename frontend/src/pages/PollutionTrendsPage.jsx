import PageHeader from "../components/ui/PageHeader";
import PollutionTrends from "../components/PollutionTrends";

function PollutionTrendsPage() {
  return (
    <div>
      <PageHeader
        title="Pollution Trends"
        description="Compare historical AQI and pollutant trends over a selected period."
      />
      <PollutionTrends />
    </div>
  );
}

export default PollutionTrendsPage;
