import PageHeader from "../components/ui/PageHeader";
import PollutionTrends from "../components/PollutionTrends";

function PollutionTrendsPage() {
  return (
    <div>
      <PageHeader
        title="Pollution trend analysis"
        description="Analyze historical AQI trends and average pollutant concentrations, including PM2.5 and PM10, across a selected date range."
      />
      <PollutionTrends />
    </div>
  );
}

export default PollutionTrendsPage;
