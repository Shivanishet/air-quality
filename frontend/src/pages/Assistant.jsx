import { useEffect, useState } from "react";
import PageHeader from "../components/ui/PageHeader";
import AIGuardChat from "../components/AIGuardChat";
import { useUserPreferences } from "../contexts/user-preferences-context";
import { getCurrentAQI } from "../services/api";
import { buildLocationContext } from "../utils/location";

function Assistant() {
  const {
    selectedLocation,
    airQualityLocationLoading,
    healthProfileLoading,
  } = useUserPreferences();
  const [current, setCurrent] = useState(null);
  const [currentError, setCurrentError] = useState("");

  useEffect(() => {
    if (airQualityLocationLoading || healthProfileLoading) return undefined;
    let active = true;
    getCurrentAQI(selectedLocation)
      .then((response) => {
        if (active) {
          setCurrent(response.data);
          setCurrentError("");
        }
      })
      .catch((error) => {
        if (!active) return;
        console.error("Could not load assistant location context:", error);
        setCurrent(null);
        setCurrentError(
          "Current AQI is unavailable; only the selected area name will be shared."
        );
      });
    return () => { active = false; };
  }, [
    airQualityLocationLoading,
    healthProfileLoading,
    selectedLocation,
  ]);

  const currentMatchesLocation = Boolean(
    current &&
    selectedLocation &&
    Number(current.latitude) === Number(selectedLocation.latitude) &&
    Number(current.longitude) === Number(selectedLocation.longitude)
  );
  const currentForLocation = currentMatchesLocation ? current : null;
  const currentLoading =
    airQualityLocationLoading ||
    healthProfileLoading ||
    (!currentForLocation && !currentError);
  const locationContext = buildLocationContext(
    selectedLocation,
    currentForLocation
  );

  return (
    <div>
      <PageHeader
        title="AI Assistant"
        description="Ask about air quality and health. Answers use your saved profile where relevant."
      />
      {currentError && <p className="error-message" role="status">{currentError}</p>}
      {!currentError && !currentLoading && currentForLocation?.data_status !== "current" && (
        <p className="chat-data-notice" role="status">
          The selected area's latest readings are outdated or unavailable and
          will not be added to your question.
        </p>
      )}
      <AIGuardChat
        locationContext={locationContext}
        locationName={selectedLocation?.name}
      />
    </div>
  );
}

export default Assistant;
