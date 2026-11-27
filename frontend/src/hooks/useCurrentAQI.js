import { useCallback, useEffect, useState } from "react";
import { getCurrentAQI } from "../services/api";

export function useCurrentAQI() {
  const [current, setCurrent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const response = await getCurrentAQI();
      setCurrent(response.data);
    } catch (err) {
      console.error("Current AQI error:", err);
      setError(
        err.response?.data?.error ||
          "Unable to load air quality data. Please check your backend."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(load, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  return { current, loading, error, reload: load, setError };
}
