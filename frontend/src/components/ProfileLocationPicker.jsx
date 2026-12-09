import { useState } from "react";
import { searchCities } from "../services/api";
import { DEFAULT_AIR_QUALITY_LOCATION } from "../utils/location";

export default function ProfileLocationPicker({
  value,
  onSelect,
  idPrefix,
  required = false,
}) {
  const [query, setQuery] = useState(value?.name || "");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const search = async () => {
    const trimmed = query.trim();
    if (!trimmed) {
      setError("Enter a city or town to search.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const response = await searchCities(
        trimmed,
        value || DEFAULT_AIR_QUALITY_LOCATION
      );
      setResults(response.data.cities || []);
      if (!response.data.cities?.length) {
        setError("No matching places found. Try a nearby city.");
      }
    } catch (requestError) {
      console.error("Could not search for profile locations:", requestError);
      setError(
        requestError.response?.data?.details ||
          requestError.response?.data?.error ||
          "Could not search locations. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  const select = (city) => {
    const location = {
      name: [
        city.name,
        city.locality,
        city.district,
        city.city,
      ].filter((part, index, parts) => part && parts.indexOf(part) === index)
        .join(", "),
      country: city.country || "",
      admin1: city.admin1 || "",
      latitude: city.latitude,
      longitude: city.longitude,
      timezone: city.timezone || "UTC",
    };
    setQuery(city.name);
    setResults([]);
    setError("");
    onSelect(location);
  };

  const handleSearchKeyDown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void search();
    }
  };

  return (
    <div className="profile-location-picker">
      <label htmlFor={`${idPrefix}-location`}>
        Main city or location <span>{required ? "Required" : "Optional"}</span>
      </label>
      <div className="profile-location-search-wrap">
        <div className="profile-location-search" role="search">
          <input
            id={`${idPrefix}-location`}
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              if (event.target.value !== value?.name) {
                onSelect(null);
              }
              setResults([]);
              setError("");
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search for a city"
            autoComplete="address-level2"
            aria-required={required}
          />
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void search()}
            disabled={loading}
          >
            {loading ? "Searching..." : "Search"}
          </button>
        </div>
        {results.length > 0 && (
          <ul className="profile-location-results" aria-label="Location results">
            {results.map((city) => (
              <li
                key={`${city.name}-${city.admin1}-${city.country}-${city.latitude}`}
              >
                <button type="button" onClick={() => select(city)}>
                  <strong>{city.name}</strong>
                  <span>
                    {[
                      city.locality,
                      city.district,
                      city.city,
                      city.admin1,
                      city.country,
                    ].filter((part, index, parts) => part && parts.indexOf(part) === index)
                      .join(", ")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {required && !value?.name && (
        <p className="profile-location-hint">
          Search for a city, then select a result.
        </p>
      )}
      {value?.name && (
        <p className="profile-location-selected">
          Selected: {value.name}
          {value.admin1 ? `, ${value.admin1}` : ""}
          {value.country ? `, ${value.country}` : ""}
        </p>
      )}
      {error && <p className="health-error" role="status">{error}</p>}
    </div>
  );
}
