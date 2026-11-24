import PageHeader from "../components/ui/PageHeader";
import Recommendations from "../components/Recommendations";

function RecommendationsPage() {
  return (
    <div>
      <PageHeader
        title="Health-aware recommendations"
        description="Activity suitability uses live AQI together with the health profile saved on this device."
      />
      <Recommendations />
    </div>
  );
}

export default RecommendationsPage;
