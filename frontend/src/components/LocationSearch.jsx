
import { useState } from "react";
import {
  searchCities,
  getCurrentAQIForLocation,
} from "../services/api";

import PollutionHotspots from "./PollutionHotspots";

export default function LocationSearch({ searchLocation }) {
  const [query, setQuery] = useState("");
  const [cities, setCities] = useState([]);
  const [selectedCities, setSelectedCities] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [error, setError] = useState("");

  // Search cities.
  const handleSearch = async (e) => {
    e.preventDefault();

    if (!query.trim()) return;

    setSearchLoading(true);
    setError("");
    setCities([]);

    try {
      const response = await searchCities(query.trim(), searchLocation);

      setCities(response.data.cities || []);

      if (!response.data.cities?.length) {
        setError("No cities found. Try another name.");
      }
    } catch (err) {
      setError(
        err.response?.data?.details ||
          err.response?.data?.error ||
          "Unable to search places."
      );
    } finally {
      setSearchLoading(false);
    }
  };

  // Add city to comparison.
  const handleCitySelect = async (city) => {
    const cityKey = `${city.latitude}-${city.longitude}`;

    const alreadyAdded = selectedCities.some(
      (item) => item.key === cityKey
    );

    if (alreadyAdded) {
      setError("This city is already added.");
      return;
    }

    if (selectedCities.length >= 5) {
      setError("You can compare up to 5 cities.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await getCurrentAQIForLocation(city);

      setSelectedCities((previous) => [
        ...previous,
        {
          key: cityKey,
          data: response.data,
        },
      ]);
    } catch (err) {
      setError(
        err.response?.data?.error ||
          `Unable to fetch AQI for ${city.name}.`
      );
    } finally {
      setLoading(false);
    }
  };

  // Remove city.
  const removeCity = (key) => {
    setSelectedCities((previous) =>
      previous.filter((item) => item.key !== key)
    );
  };

  // Refresh all selected cities.
  const refreshComparison = async () => {
    if (!selectedCities.length) return;

    setLoading(true);
    setError("");

    try {
      const updated = await Promise.all(
        selectedCities.map(async (item) => {
          const city = {
            name: item.data.city,
            latitude: item.data.latitude,
            longitude: item.data.longitude,
            timezone: item.data.timezone || "Asia/Kolkata",
          };

          const response = await getCurrentAQIForLocation(city);

          return {
            key: item.key,
            data: response.data,
          };
        })
      );

      setSelectedCities(updated);
    } catch {
      setError("Unable to refresh all selected cities.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="location-search">
      <h2>Compare Locations</h2>

      <p>
        Search and compare AQI estimates across up to 5 places.
      </p>

      <div className="location-search-picker">
        <form
          onSubmit={handleSearch}
          className="location-search-form"
        >
          <input
            type="text"
            placeholder="Search a locality or city"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />

          <button type="submit" disabled={searchLoading}>
            {searchLoading ? "Searching..." : "Search"}
          </button>
        </form>

        {error && (
          <p className="location-error" role="alert">
            {error}
          </p>
        )}

        {cities.length > 0 && (
          <div className="city-results">
            <h3>Search Results</h3>

            {cities.map((city, index) => (
              <button
                key={`${city.name}-${city.latitude}-${index}`}
                className="city-result"
                onClick={() => handleCitySelect(city)}
                type="button"
                disabled={loading}
              >
                <span>
                  <strong>{city.name}</strong>

                  <small>
                    {[
                      city.locality,
                      city.district,
                      city.city,
                      city.admin1,
                      city.country,
                    ]
                      .filter(
                        (part, index, parts) =>
                          part && parts.indexOf(part) === index
                      )
                      .join(", ")}
                  </small>
                </span>

                <span>Add to Compare +</span>
              </button>
            ))}
          </div>
        )}

        {loading && (
          <p className="loading-message">
            Fetching air quality data...
          </p>
        )}

        {/* CITY COMPARISON */}
        {selectedCities.length > 0 && (
          <div className="city-comparison">
            <div className="comparison-heading">
              <h3>Air Quality Comparison</h3>

              <button
                type="button"
                onClick={refreshComparison}
                disabled={loading}
              >
                Refresh Comparison
              </button>
            </div>

            <div className="comparison-grid">
              {selectedCities.map((item) => (
                <div
                  className="comparison-card"
                  key={item.key}
                >
                  <button
                    className="remove-city"
                    onClick={() => removeCity(item.key)}
                    type="button"
                    aria-label={`Remove ${item.data.city}`}
                  >
                    ×
                  </button>

                  <h3>{item.data.city}</h3>

                  <div className="location-aqi-value">
                    {item.data.us_aqi}
                  </div>

                  <strong>{item.data.category}</strong>

                  <p>{item.data.health_message}</p>

                  <p>
                    <strong>Recommendation:</strong>{" "}
                    {item.data.recommendation}
                  </p>

                  <h4>Pollutants</h4>

                  <div className="location-pollutants">
                    {Object.entries(
                      item.data.pollutants || {}
                    ).map(([name, value]) => {
                      const assessment =
                        item.data.pollutant_assessments?.[name];

                      return (
                        <div key={name}>
                          <span>
                            {assessment?.name ||
                              name.replaceAll("_", " ").toUpperCase()}
                          </span>

                          <strong>
                            {value} {assessment?.unit || "µg/m³"}
                          </strong>

                          {assessment?.level && (
                            <small>{assessment.level}</small>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <small>
                    Updated:{" "}
                    {new Date(item.data.timestamp).toLocaleString()}
                  </small>
                </div>
              ))}
            </div>

            <p className="comparison-count">
              Comparing {selectedCities.length} of 5 places
            </p>

            {/* POLLUTION HOTSPOT DETECTION */}
            <PollutionHotspots locations={selectedCities} />
          </div>
        )}
      </div>
    </section>
  );
}
