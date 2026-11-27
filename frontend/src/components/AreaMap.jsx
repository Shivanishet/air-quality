import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from "react-leaflet";
import L from "leaflet";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerRetinaIcon from "leaflet/dist/images/marker-icon-2x.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";
import { LocateFixed, MapPin, Search } from "lucide-react";
import {
  getCurrentAQIForLocation,
  getDrivingRoute,
  getLocationConditions,
  searchCities,
} from "../services/api";
import "leaflet/dist/leaflet.css";

const CITY_CENTER = [12.9716, 77.5946];

const markerOptions = {
  iconUrl: markerIcon,
  iconRetinaUrl: markerRetinaIcon,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
};

const originMarkerIcon = new L.Icon({
  ...markerOptions,
  className: "route-source-marker",
});

const destinationMarkerIcon = new L.Icon({
  ...markerOptions,
  className: "route-destination-marker",
});

function getWeatherDescription(code) {
  if (code === 0) return "Clear sky";
  if ([1, 2].includes(code)) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if ([45, 48].includes(code)) return "Foggy";
  if ([51, 53, 55, 56, 57].includes(code)) return "Drizzle";
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return "Rain";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "Snow";
  if ([95, 96, 99].includes(code)) return "Thunderstorm";
  return "Unknown conditions";
}

function formatDuration(seconds) {
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours ? `${hours} hr ${minutes} min` : `${minutes} min`;
}

function formatDistance(meters) {
  return meters >= 1000
    ? `${(meters / 1000).toFixed(1)} km`
    : `${Math.round(meters)} m`;
}

function MapClickHandler({ onSelect }) {
  useMapEvents({
    click(event) {
      onSelect({
        name: "Selected map area",
        latitude: event.latlng.lat,
        longitude: event.latlng.lng,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      });
    },
  });
  return null;
}

function MapCenter({ position }) {
  const map = useMap();

  useEffect(() => {
    if (position) map.setView(position, Math.max(map.getZoom(), 14));
  }, [map, position]);

  return null;
}

function AreaMap({ onLocationContextChange }) {
  const [selected, setSelected] = useState(null);
  const [origin, setOrigin] = useState(null);
  const [reading, setReading] = useState(null);
  const [weather, setWeather] = useState(null);
  const [routeResult, setRouteResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [mapSelectionTarget, setMapSelectionTarget] = useState("destination");
  const requestId = useRef(0);
  const routeRequestId = useRef(0);

  const routeOriginKey = origin
    ? `${origin.latitude},${origin.longitude}`
    : "";
  const routeDestinationKey = selected
    ? `${selected.latitude},${selected.longitude}`
    : "";
  const hasCurrentRouteResult =
    routeResult?.originKey === routeOriginKey &&
    routeResult?.destinationKey === routeDestinationKey;
  const route = hasCurrentRouteResult ? routeResult.data : null;
  const routeError = hasCurrentRouteResult ? routeResult.error : "";
  const routeLoading = Boolean(origin && selected && !hasCurrentRouteResult);

  const selectLocation = useCallback(async (location) => {
    const id = ++requestId.current;
    const selectedLocation = {
      ...location,
      latitude: Number(location.latitude),
      longitude: Number(location.longitude),
    };

    setSelected(selectedLocation);
    setReading(null);
    setWeather(null);
    setLocationError("");
    setSearchError("");
    setLoading(true);

    const results = await Promise.allSettled([
      getCurrentAQIForLocation(selectedLocation),
      getLocationConditions(
        selectedLocation.latitude,
        selectedLocation.longitude
      ),
    ]);

    if (id === requestId.current) {
      const [aqiResult, weatherResult] = results;
      if (aqiResult.status === "fulfilled") {
        setReading(aqiResult.value.data);
      }
      if (weatherResult.status === "fulfilled") {
        setWeather(weatherResult.value.data.current || null);
      }

      const failedRequests = [];
      if (aqiResult.status === "rejected") failedRequests.push("air quality");
      if (weatherResult.status === "rejected") failedRequests.push("weather");
      if (failedRequests.length) {
        setLocationError(
          `Could not load ${failedRequests.join(" and ")} for this location.`
        );
      }
      setLoading(false);
    }
  }, []);

  const selectMapPoint = (coordinates) => {
    if (mapSelectionTarget === "origin") {
      setOrigin({
        ...coordinates,
        name: "Selected map starting point",
        source: "map",
      });
      setMapSelectionTarget("destination");
      setLocationError("");
      return;
    }

    selectLocation({
      ...coordinates,
      name: "Selected map destination",
      source: "map",
    });
  };

  const handleSearch = async (event) => {
    event.preventDefault();
    if (!query.trim() || searchLoading) return;

    setSearchLoading(true);
    setSearchError("");
    setSearchResults([]);
    try {
      const response = await searchCities(query.trim());
      const cities = response.data.cities || [];
      setSearchResults(cities);
      if (!cities.length) setSearchError("No matching places found.");
    } catch (error) {
      setSearchError(
        error.response?.data?.error || "Could not search for that place."
      );
    } finally {
      setSearchLoading(false);
    }
  };

  const chooseCity = (city) => {
    const placeName = [
      city.name,
      city.admin1,
      city.country,
    ].filter(Boolean).join(", ");
    setQuery("");
    setSearchResults([]);
    const location = { ...city, name: placeName, source: "search" };
    if (mapSelectionTarget === "origin") {
      setOrigin(location);
      setLocationError("");
      setMapSelectionTarget("destination");
    } else {
      selectLocation(location);
    }
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setLocationError("Location access is not available in this browser.");
      return;
    }

    setLocationError("");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const currentLocation = {
          name: "My current location",
          latitude: coords.latitude,
          longitude: coords.longitude,
          timezone:
            Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
          source: "device",
        };
        setLocating(false);
        setOrigin(currentLocation);
        if (!selected) selectLocation(currentLocation);
      },
      (error) => {
        setLocating(false);
        setLocationError(
          error.code === error.PERMISSION_DENIED
            ? "Location permission was denied. Allow it in your browser settings."
            : "Could not get your location. Select a point on the map instead."
        );
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  };

  useEffect(() => {
    if (!origin || !selected) return undefined;

    const id = ++routeRequestId.current;

    getDrivingRoute(origin, selected)
      .then((response) => {
        if (id === routeRequestId.current) {
          setRouteResult({
            originKey: `${origin.latitude},${origin.longitude}`,
            destinationKey: `${selected.latitude},${selected.longitude}`,
            data: response.data,
            error: "",
          });
        }
      })
      .catch((error) => {
        if (id === routeRequestId.current) {
          setRouteResult({
            originKey: `${origin.latitude},${origin.longitude}`,
            destinationKey: `${selected.latitude},${selected.longitude}`,
            data: null,
            error:
              error.response?.data?.error ||
              "Could not calculate a driving route.",
          });
        }
      });

    return () => {
      routeRequestId.current += 1;
    };
  }, [origin, selected]);

  useEffect(() => {
    if (!selected) {
      onLocationContextChange("");
      return;
    }

    const context = [`Selected place: ${selected.name}.`];
    if (reading) {
      const pollutants = Object.entries(reading.pollutants || {})
        .map(([name, value]) => `${name.replaceAll("_", " ")} ${value} µg/m³`)
        .join(", ");
      context.push(
        `Current air quality estimate: AQI ${reading.us_aqi} (${reading.category}). ${pollutants ? `Pollutants: ${pollutants}.` : ""}`
      );
    }
    if (weather) {
      context.push(
        `Current weather: ${getWeatherDescription(weather.weather_code)}, ${weather.temperature_2m}°C, precipitation ${weather.precipitation} mm, humidity ${weather.relative_humidity_2m}%, wind ${weather.wind_speed_10m} km/h.`
      );
    }
    if (origin && route) {
      context.push(
        `Driving route from ${origin.name} to ${selected.name}: about ${formatDuration(route.duration_seconds)}, ${formatDistance(route.distance_meters)}. ${route.duration_basis}`
      );
    } else if (origin && routeLoading) {
      context.push(`A driving route from ${origin.name} is being calculated.`);
    }
    onLocationContextChange(context.join("\n"));
  }, [
    onLocationContextChange,
    origin,
    reading,
    route,
    routeLoading,
    selected,
    weather,
  ]);

  const selectedPosition = useMemo(
    () => selected ? [selected.latitude, selected.longitude] : null,
    [selected]
  );
  const originPosition = useMemo(
    () => origin ? [origin.latitude, origin.longitude] : null,
    [origin]
  );
  const routePositions = useMemo(
    () => route?.geometry?.map(([longitude, latitude]) => [latitude, longitude]) || [],
    [route]
  );

  return (
    <section className="area-map-panel" aria-label="Local air quality map">
      <div className="area-map-heading">
        <div>
          <h2>Live conditions and route</h2>
          <p>Choose a start and destination using search, the map, or your current location.</p>
        </div>
        <button
          type="button"
          className="refresh-button"
          onClick={useMyLocation}
          disabled={loading || locating || origin?.source === "device"}
        >
          <LocateFixed size={16} />
          {locating
            ? "Finding your location..."
            : origin?.source === "device"
              ? "Current location set as start"
              : "Use my location as start"}
        </button>
      </div>

      <div className="area-map-point-controls" role="group" aria-label="Choose which route point to set">
        <span>Next map click or place search sets:</span>
        <button
          type="button"
          aria-pressed={mapSelectionTarget === "origin"}
          onClick={() => setMapSelectionTarget("origin")}
        >
          Starting point
        </button>
        <button
          type="button"
          aria-pressed={mapSelectionTarget === "destination"}
          onClick={() => setMapSelectionTarget("destination")}
        >
          Destination
        </button>
      </div>

      <form className="area-map-search" onSubmit={handleSearch}>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={
            mapSelectionTarget === "origin"
              ? "Search for a starting point"
              : "Search for a destination"
          }
          aria-label={
            mapSelectionTarget === "origin"
              ? "Search for a starting point"
              : "Search for a destination"
          }
        />
        <button type="submit" disabled={searchLoading || !query.trim()}>
          <Search size={16} />
          {searchLoading
            ? "Searching..."
            : `Search ${mapSelectionTarget === "origin" ? "start" : "destination"}`}
        </button>
      </form>

      {searchError && <p className="area-map-error" role="alert">{searchError}</p>}
      {searchResults.length > 0 && (
        <div className="area-map-search-results" aria-label="Search results">
          {searchResults.map((city) => (
            <button
              type="button"
              key={`${city.name}-${city.latitude}-${city.longitude}`}
              onClick={() => chooseCity(city)}
            >
              <strong>{city.name}</strong>
              <span>{[city.admin1, city.country].filter(Boolean).join(", ")}</span>
            </button>
          ))}
        </div>
      )}

      <div className="area-map" aria-label="Interactive OpenStreetMap">
        <MapContainer
          center={CITY_CENTER}
          zoom={12}
          scrollWheelZoom
          className="area-map-canvas"
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <MapClickHandler onSelect={selectMapPoint} />
          {selectedPosition && <MapCenter position={selectedPosition} />}
          {routePositions.length > 0 && (
            <Polyline positions={routePositions} pathOptions={{ color: "#15803d", weight: 5 }} />
          )}
          {originPosition && (
            <Marker position={originPosition} icon={originMarkerIcon}>
              <Popup>Starting point: {origin.name}</Popup>
            </Marker>
          )}
          {selectedPosition && (
            <Marker position={selectedPosition} icon={destinationMarkerIcon}>
              <Popup>Destination: {selected.name}</Popup>
            </Marker>
          )}
        </MapContainer>
      </div>

      <p className="area-map-privacy">
        Blue pin: source. Red pin: destination. Map tiles use OpenStreetMap;
        weather and AQI use Open-Meteo. Driving routes use OSRM without live traffic.
      </p>

      {locationError && <p className="area-map-error" role="alert">{locationError}</p>}
      {loading && <p className="loading-message">Checking live conditions...</p>}

      {selected && (
        <div className="area-map-reading">
          <div className="area-reading-title">
            <MapPin size={17} />
            <strong>{selected.name}</strong>
            <span>{selected.latitude.toFixed(3)}, {selected.longitude.toFixed(3)}</span>
          </div>
          {(reading || weather) && (
            <div className="area-condition-grid">
              {reading && (
                <div>
                  <span>Air quality</span>
                  <strong>AQI {reading.us_aqi} · {reading.category}</strong>
                </div>
              )}
              {weather && (
                <div>
                  <span>Weather</span>
                  <strong>{getWeatherDescription(weather.weather_code)}</strong>
                  <small>
                    {weather.temperature_2m}°C · Rain {weather.precipitation} mm
                    · Humidity {weather.relative_humidity_2m}%
                  </small>
                </div>
              )}
            </div>
          )}
          {reading && <p>{reading.health_message}</p>}
          {origin && (
            <div className="area-route-summary" aria-live="polite">
              <strong>Route from {origin.name}</strong>
              {routeLoading && <span>Calculating driving time...</span>}
              {route && (
                <span>
                  {formatDuration(route.duration_seconds)} · {formatDistance(route.distance_meters)}
                  {" "}· estimated; no live traffic
                </span>
              )}
              {routeError && <span role="alert">{routeError}</span>}
            </div>
          )}
          <p className="area-reading-note">
            Weather and air quality are regional model estimates, not readings
            from an exact street sensor.
          </p>
        </div>
      )}
    </section>
  );
}

export default AreaMap;
