import PageHeader from "../components/ui/PageHeader";
import LocationSearch from "../components/LocationSearch";
import AreaMap from "../components/AreaMap";
import { useUserPreferences } from "../contexts/user-preferences-context";

function Hotspots() {
  const { selectedLocation } = useUserPreferences();

  return (
    <div className="map-page">
      <PageHeader
        title="Air Quality Map"
        description="Explore conditions and routes around your selected location."
      />
      <AreaMap selectedLocation={selectedLocation} />
      <LocationSearch searchLocation={selectedLocation} />
    </div>
  );
}

export default Hotspots;
