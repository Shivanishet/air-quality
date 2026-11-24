import PageHeader from "../components/ui/PageHeader";
import LocationSearch from "../components/LocationSearch";

function Hotspots() {
  return (
    <div>
      <PageHeader
        title="Pollution hotspots"
        description="Search cities, compare live AQI, and rank locations among the places you add. Rankings use retrieved AQI only — there is no city map layer in the current API."
      />
      <LocationSearch />
    </div>
  );
}

export default Hotspots;
