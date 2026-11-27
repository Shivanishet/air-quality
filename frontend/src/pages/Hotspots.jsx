import PageHeader from "../components/ui/PageHeader";
import LocationSearch from "../components/LocationSearch";
import AreaMap from "../components/AreaMap";
import AIGuardChat from "../components/AIGuardChat";
import { useState } from "react";

function Hotspots() {
  const [locationContext, setLocationContext] = useState("");

  return (
    <div>
      <PageHeader
        title="Pollution hotspots"
        description="Use the map and AIGuard for local conditions, then compare live air quality across cities below."
      />
      <div className="hotspot-map-assistant">
        <AreaMap onLocationContextChange={setLocationContext} />
        <div className="map-assistant-panel">
          <h2>Ask about this area</h2>
          <p>
            Ask about local weather, air quality, health guidance, or the
            estimated drive. Live location context is included automatically.
          </p>
          <AIGuardChat compact locationContext={locationContext} />
        </div>
      </div>
      <LocationSearch />
    </div>
  );
}

export default Hotspots;
