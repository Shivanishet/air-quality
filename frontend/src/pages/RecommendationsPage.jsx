import PageHeader from "../components/ui/PageHeader";
import Recommendations from "../components/Recommendations";

function RecommendationsPage() {
  return (
    <div>
      <PageHeader
        title="Health-aware recommendations"
        description="Activity guidance combines live AQI, your account's saved health profile, and the planned duration."
      />
      <Recommendations />
    </div>
  );
}

export default RecommendationsPage;
