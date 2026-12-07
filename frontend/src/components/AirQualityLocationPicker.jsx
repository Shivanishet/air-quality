import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { LocateFixed, MapPin, Search, X } from "lucide-react";
import { useUserPreferences } from "../contexts/user-preferences-context";
import {
  getCurrentBrowserPosition,
  createLocationFromCity,
} from "../utils/location";
import {
  reverseGeocodeLocation,
  searchCities,
} from "../services/api";

function AirQualityLocationPicker() {
  const {
    selectedLocation,
    selectedLocationSource,
    currentLocationActive,
    airQualityLocationLoading,
    airQualityLocationError,
    selectedLocationPersistenceError,
    airQualityLocation,
    saveAirQualityLocation,
    updateSelectedLocation,
    deactivateCurrentLocation,
    resetAirQualityLocation,
  } = useUserPreferences();
  const placeName = [
    selectedLocation.name,
    selectedLocation.admin1 || selectedLocation.country,
  ].filter(Boolean).join(", ");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(placeName);
  const [results, setResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const previousPlaceName = useRef(placeName);
  const sourceLabel = selectedLocationSource === "device"
    ? currentLocationActive
      ? "Live Location Enabled"
      : "Saved GPS Coordinates"
    : selectedLocationSource === "manual"
      ? "Manually Selected Location"
      : selectedLocationSource === "profile"
        ? "Profile Location"
        : "Bengaluru fallback";
  const currentLocationEnabled = currentLocationActive;
  const searchLatitude = selectedLocation.latitude;
  const searchLongitude = selectedLocation.longitude;
  const searchLocationName = selectedLocation.name;

  useEffect(() => {
    if (query === previousPlaceName.current) {
      setQuery(placeName);
    }
    previousPlaceName.current = placeName;
  }, [placeName, query]);

  useEffect(() => {
    const openLocationPicker = () => {
      setOpen(true);
      setResults([]);
      setError("");
      setMessage("");
    };
    window.addEventListener(
      "aiguard:open-air-quality-location-picker",
      openLocationPicker
    );
    return () => window.removeEventListener(
      "aiguard:open-air-quality-location-picker",
      openLocationPicker
    );
  }, []);

  const placeDetails = (city) => [...new Set([
    city.locality,
    city.district,
    city.city,
    city.admin1,
    city.country,
  ].filter(Boolean))].join(", ");

  useEffect(() => {
    let active = true;
    const trimmed = query.trim();
    if (!open || trimmed.length < 2 || trimmed === placeName) {
      return () => { active = false; };
    }

    const timer = window.setTimeout(async () => {
      setSearchLoading(true);
      setError("");
      try {
        const response = await searchCities(trimmed, {
          name: searchLocationName,
          latitude: searchLatitude,
          longitude: searchLongitude,
        });
        if (!active) return;
        setResults(response.data.cities || []);
        if (!response.data.cities?.length) {
          setError("No matching places found. Try a nearby locality or city.");
        }
      } catch (requestError) {
        if (!active) return;
        console.error("Could not search for an AQI location:", requestError);
        setResults([]);
        setError(
          requestError.response?.data?.details ||
            requestError.response?.data?.error ||
            "Could not search locations. Please try again."
        );
      } finally {
        if (active) setSearchLoading(false);
      }
    }, 350);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    open,
    query,
    placeName,
    searchLatitude,
    searchLongitude,
    searchLocationName,
  ]);

  const requestCurrentLocation = async () => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const position = await getCurrentBrowserPosition(
        window.navigator.geolocation,
        { maximumAge: 0 }
      );
      let location = {
        name: "My current location",
        latitude: position.latitude,
        longitude: position.longitude,
        timezone:
          Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      };
      let addressUnavailable = false;
      try {
        const response = await reverseGeocodeLocation(
          position.latitude,
          position.longitude
        );
        if (response.data?.location) {
          location = { ...location, ...response.data.location };
        } else {
          addressUnavailable = true;
        }
      } catch {
        addressUnavailable = true;
      }
      const saved = updateSelectedLocation(
        {
          ...location,
          latitude: position.latitude,
          longitude: position.longitude,
        },
        "gps"
      );
      setQuery([
        saved.name,
        saved.admin1 || saved.country,
      ].filter(Boolean).join(", "));
      setMessage(
        addressUnavailable
          ? `GPS coordinates updated to ${saved.name}; address lookup is unavailable.`
          : `Monitoring location updated to ${saved.name}.`
      );
      setOpen(false);
    } catch (requestError) {
      deactivateCurrentLocation();
      setOpen(true);
      setError(
        requestError.response?.data?.error ||
          requestError.message ||
          "Could not determine your current location. Search for a place instead."
      );
    } finally {
      setBusy(false);
    }
  };

  const search = (event) => {
    event.preventDefault();
    if (query.trim().length < 2) {
      setError("Enter at least two characters to search.");
    }
  };

  const selectCity = async (city) => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const saved = await saveAirQualityLocation(createLocationFromCity(city));
      setQuery([
        saved.name,
        saved.admin1 || saved.country,
      ].filter(Boolean).join(", "));
      setResults([]);
      setMessage(`Monitoring location updated to ${saved.name}.`);
      setOpen(false);
    } catch (requestError) {
      console.error("Could not save the selected AQI location:", requestError);
      setError(
        requestError.response?.data?.error ||
          "Could not save this location. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };

  const resetLocation = async () => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await resetAirQualityLocation();
      setMessage("Using your saved profile location or the Bengaluru fallback.");
      setOpen(false);
    } catch (requestError) {
      console.error("Could not reset the AQI location:", requestError);
      setError("Could not reset the location. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleSearchKeyDown = (event) => {
    if (event.key === "Escape") setOpen(false);
  };

  return (
    <div className="air-quality-location-control">
      <div className="air-quality-location-actions">
        <button
          type="button"
          className={`location-chip ${
            currentLocationEnabled
              ? "location-chip--device"
              : "location-chip--disabled"
          } ${selectedLocationSource === "fallback" ? "location-chip--fallback" : ""}`}
          onClick={() => {
            const nextOpen = !open;
            setOpen(nextOpen);
            setResults([]);
            setSearchLoading(false);
            setError("");
            setMessage("");
          }}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={`Change air quality location. Current location: ${placeName}`}
          title="Search for a place"
        >
          <span className="status-dot" aria-hidden="true" />
          {currentLocationEnabled ? (
            <LocateFixed size={14} aria-hidden="true" />
          ) : (
            <MapPin size={14} aria-hidden="true" />
          )}
          <span className="location-chip-label">{placeName}</span>
          <span className="location-chip-source">
            {currentLocationEnabled
              ? "Live Location Enabled"
              : "Enable Current Location"}
          </span>
        </button>
        <button
          type="button"
          className="air-quality-current-location"
          onClick={() => void requestCurrentLocation()}
          disabled={busy || airQualityLocationLoading}
          aria-label={selectedLocationSource === "device"
            && currentLocationEnabled
            ? "Refresh my current GPS location"
            : "Switch AQI monitoring to current GPS location"}
          title={selectedLocationSource === "device"
            && currentLocationEnabled
            ? "Refresh my current GPS location"
            : "Switch to current GPS location"}
        >
          <LocateFixed size={15} aria-hidden="true" />
          {currentLocationEnabled
            ? "Refresh My Location"
            : "Use My Current Location"}
        </button>
      </div>

      {open && (
        <section
          className="air-quality-location-popover"
          role="dialog"
          aria-label="Choose an air quality location"
        >
          <div className="air-quality-location-heading">
            <div>
              <strong>AQI Location</strong>
              <p>{placeName}</p>
              <small>{sourceLabel}</small>
            </div>
            <button
              type="button"
              className="air-quality-location-close"
              onClick={() => setOpen(false)}
              aria-label="Close location chooser"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>

          {airQualityLocationLoading ? (
            <p className="air-quality-location-status" role="status">
              Loading your saved location…
            </p>
          ) : selectedLocationSource === "fallback" ? (
            <p className="air-quality-location-status" role="status">
              Using Bengaluru fallback because no saved location is available.
            </p>
          ) : (
            <p className="air-quality-location-status" role="status">
              {sourceLabel}. Air quality is estimated for this selected area.
            </p>
          )}
          {airQualityLocationError && (
            <p className="air-quality-location-error" role="alert">
              {airQualityLocationError}
            </p>
          )}
          {selectedLocationPersistenceError && (
            <p className="air-quality-location-status" role="status">
              {selectedLocationPersistenceError}
            </p>
          )}

          <form className="air-quality-location-search" onSubmit={search}>
            <label htmlFor="aqi-location-search">Search any place</label>
            <div className="air-quality-location-search-row">
              <div className="air-quality-location-input-wrap">
                <input
                  id="aqi-location-search"
                  type="search"
                  value={query}
                  disabled={busy || airQualityLocationLoading}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setResults([]);
                    setSearchLoading(false);
                    setError("");
                  }}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Locality, market, landmark or city"
                  autoComplete="off"
                  maxLength={100}
                />
                {query && (
                  <button
                    type="button"
                    className="air-quality-location-clear"
                    disabled={busy || airQualityLocationLoading}
                    onClick={() => {
                      setQuery("");
                      setResults([]);
                      setSearchLoading(false);
                      setError("");
                    }}
                    aria-label="Clear location search"
                    title="Clear search text"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                className="air-quality-location-search-button"
                disabled={busy || searchLoading || airQualityLocationLoading}
                aria-label="Search locations"
              >
                {searchLoading ? "…" : <Search size={16} aria-hidden="true" />}
              </button>
            </div>
          </form>

          {results.length > 0 && (
            <ul className="air-quality-location-results" aria-label="Search results">
              {results.map((city) => (
                <li key={`${city.name}-${city.admin1}-${city.country}-${city.latitude}`}>
                  <button
                    type="button"
                    onClick={() => void selectCity(city)}
                    disabled={busy}
                  >
                    <strong>{city.name}</strong>
                    <span>{placeDetails(city)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {error && <p className="air-quality-location-error" role="alert">{error}</p>}
          {message && <p className="air-quality-location-status" role="status">{message}</p>}

          <details className="air-quality-location-privacy">
            <summary>Location privacy</summary>
            <p>
              GPS is requested only after you choose it. AQI uses the selected
              coordinates. Locality lookup uses rounded coordinates; saved AQI
              coordinates retain six decimal places.
            </p>
          </details>
          <div className="air-quality-location-footer">
            {airQualityLocation && (
              <button
                type="button"
                className="air-quality-reset-location"
                onClick={() => void resetLocation()}
                disabled={busy}
              >
                Use Profile Location
              </button>
            )}
            <Link to="/hotspots" onClick={() => setOpen(false)}>
              Explore Air Quality Map
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}

export default AirQualityLocationPicker;
