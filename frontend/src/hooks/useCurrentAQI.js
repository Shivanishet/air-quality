import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentAQI } from "../services/api";
import { useUserPreferences } from "../contexts/user-preferences-context";

export function useCurrentAQI() {
  const {
    selectedLocation,
    airQualityLocationLoading,
    healthProfileLoading,
  } = useUserPreferences();
  const [currentRecord, setCurrentRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [requestLocationKey, setRequestLocationKey] = useState(null);
  const requestId = useRef(0);
  const locationKey = selectedLocation
    ? [
        selectedLocation.latitude,
        selectedLocation.longitude,
        selectedLocation.timezone || "auto",
      ].join(":")
    : "";
  const recordMatchesLocation = currentRecord?.locationKey === locationKey;
  const current = recordMatchesLocation ? currentRecord.data : null;

  const load = useCallback(async () => {
    const id = ++requestId.current;
    try {
      setRequestLocationKey(locationKey);
      setLoading(true);
      setError("");
      const response = await getCurrentAQI(selectedLocation);
      if (id === requestId.current) {
        setCurrentRecord({
          locationKey,
          data: response.data,
          fetchedAt: new Date(),
        });
      }
    } catch (err) {
      if (id !== requestId.current) return;
      console.error("Current AQI error:", err);
      setError(
        err.response?.data?.error ||
          "Unable to load air quality data. Please check your backend."
      );
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [locationKey, selectedLocation]);

  useEffect(() => {
    if (airQualityLocationLoading || healthProfileLoading) return undefined;
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => {
      window.clearTimeout(timer);
      requestId.current += 1;
    };
  }, [
    airQualityLocationLoading,
    healthProfileLoading,
    load,
  ]);

  return {
    current,
    loading: loading || requestLocationKey !== locationKey,
    error,
    reload: load,
    setError,
    fetchedAt: recordMatchesLocation ? currentRecord.fetchedAt : null,
  };
}
