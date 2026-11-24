import { Link } from "react-router-dom";
import PageHeader from "../components/ui/PageHeader";
import SmartActivityPlanner from "../components/SmartActivityPlanner";

function ActivityPlanner() {
  return (
    <div>
      <PageHeader
        title="Smart activity planner"
        description="Recommended time slots come from the 24-hour forecast, your saved activity preference, and health profile."
        actions={
          <Link className="btn-secondary" to="/profile">
            Update health profile
          </Link>
        }
      />
      <SmartActivityPlanner />
    </div>
  );
}

export default ActivityPlanner;
