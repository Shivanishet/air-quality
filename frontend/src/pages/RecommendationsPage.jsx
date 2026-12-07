import PageHeader from "../components/ui/PageHeader";
import Recommendations from "../components/Recommendations";

function RecommendationsPage() {
  return (
    <div>
      <PageHeader
        title="Health Recommendations"
        description="Guidance for your selected activity and duration."
      />
      <Recommendations />
    </div>
  );
}

export default RecommendationsPage;
