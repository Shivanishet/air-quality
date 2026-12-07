import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import PageHeader from "../components/ui/PageHeader";
import SmartActivityPlanner from "../components/SmartActivityPlanner";
import { useUserPreferences } from "../contexts/user-preferences-context";

function ActivityPlanner() {
  const location = useLocation();
  const { selectedLocation } = useUserPreferences();

  useEffect(() => {
    if (location.hash !== "#weekly-schedule") return undefined;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById("weekly-schedule")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [location.hash, location.key]);

  return (
    <div>
      <PageHeader
        title="Activity Planner"
        description={`Forecast-based activity windows for ${selectedLocation.name}.`}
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
