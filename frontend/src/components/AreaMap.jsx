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
  getSmartCommuteRecommendation,
  reverseGeocodeLocation,
  searchCities,
} from "../services/api";
import {
  AQI_CATEGORIES,
  formatReadingTimestamp,
  getAqiCategory,
  getRouteAqiSegments,
  getRouteCards,
  hasAqiValue,
  isValidRouteGeometry,
} from "../utils/areaMap";
import {
  getCurrentBrowserPosition,
  isValidLocation,
} from "../utils/location";
import "leaflet/dist/leaflet.css";

const CITY_CENTER = [12.9716, 77.5946];
const DEFAULT_LOCATION = {
  name: "Bengaluru, India",
  latitude: CITY_CENTER[0],
  longitude: CITY_CENTER[1],
  timezone: "Asia/Kolkata",
  source: "default",
};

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

const neutralLocationMarkerIcon = new L.Icon({
  ...markerOptions,
  className: "route-destination-marker aqi-marker-unavailable",
});

function getAqiMarkerIcon(aqi) {
  const category = getAqiCategory(aqi);
  if (!category) return neutralLocationMarkerIcon;

  return L.divIcon({
    className: "aqi-marker-shell",
    html: `<span class="aqi-map-marker" style="--aqi-marker-color: ${category.color}"></span>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12],
  });
}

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

function formatCommuteTime(timestamp) {
  if (!timestamp) return "Unavailable";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  return date.toLocaleString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function getRouteLabel(route) {
  const roadNames = Array.isArray(route?.road_names)
    ? route.road_names.filter((name) => typeof name === "string" && name.trim())
    : [];
  if (!roadNames.length) {
    return `Driving alternative ${route?.route_index + 1}`;
  }
  const visibleNames = roadNames.slice(0, 2);
  const additionalRoads = roadNames.length - visibleNames.length;
  return `Via ${visibleNames.join(" → ")}${
    additionalRoads > 0 ? ` +${additionalRoads} more` : ""
  }`;
}

function getAvailablePollutants(reading) {
  return Object.entries(reading?.pollutants || {}).filter(([, value]) =>
    value !== null &&
    value !== undefined &&
    value !== "" &&
    Number.isFinite(Number(value))
  );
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

function RouteBounds({ geometry, positions }) {
  const map = useMap();

  useEffect(() => {
    if (!isValidRouteGeometry(geometry)) return;
    const points = geometry.map(([longitude, latitude]) => [
      latitude,
      longitude,
    ]);
    positions
      .filter(Boolean)
      .forEach((position) => points.push(position));
    const bounds = L.latLngBounds(points);
    if (bounds.isValid()) {
      map.fitBounds(bounds.pad(0.12), { maxZoom: 15, animate: false });
    }
  }, [geometry, map, positions]);

  return null;
}

function RouteSegmentDetails({ segment }) {
  const sample = segment.sample;
  const category = segment.category;
  const pollutantLabels = {
    pm2_5: "PM2.5",
    pm10: "PM10",
    carbon_monoxide: "CO",
    nitrogen_dioxide: "NO₂",
    sulphur_dioxide: "SO₂",
    ozone: "O₃",
  };
  const pollutantInputs = Object.entries(sample?.pollutant_inputs || {})
    .filter(([, value]) => Number.isFinite(Number(value)))
    .map(([name, value]) =>
      `${pollutantLabels[name] || name}: ${Number(value).toFixed(2)} µg/m³`
    );
  const hasCoordinates =
    Number.isFinite(sample?.latitude) &&
    Number.isFinite(sample?.longitude);

  return (
    <div className="area-route-aqi-detail">
      <strong>
        {category && segment.aqi !== null
          ? `AQI ${segment.aqi.toFixed(1)} · ${category.label}`
          : "AQI unavailable"}
      </strong>
      <span>
        Sample location:{" "}
        {hasCoordinates
          ? `${sample.latitude.toFixed(4)}, ${sample.longitude.toFixed(4)}`
          : "Unavailable"}
      </span>
      {sample?.forecast_time && (
        <span>
          Forecast:{" "}
          {formatReadingTimestamp(sample.forecast_time, sample.timezone)}
        </span>
      )}
      <span>
        Source: {sample?.data_source || "No route AQI source returned"}
      </span>
      <span>
        {sample?.measurement_basis ||
          "Regional estimate; not a street-level measurement."}
      </span>
      <span>
        Model pollutant inputs (not pollutant forecasts):{" "}
        {pollutantInputs.length
          ? pollutantInputs.join(" · ")
          : "Unavailable for this forecast sample"}
      </span>
    </div>
  );
}

function normalizeMapLocation(location) {
  if (!isValidLocation(location)) return null;
  return {
    ...location,
    latitude: Number(location.latitude),
    longitude: Number(location.longitude),
  };
}

function AreaMap({
  selectedLocation = DEFAULT_LOCATION,
  onLocationContextChange,
}) {
  const [selected, setSelected] = useState(
    () => normalizeMapLocation(selectedLocation) || DEFAULT_LOCATION
  );
  const [origin, setOrigin] = useState(null);
  const [reading, setReading] = useState(null);
  const [weather, setWeather] = useState(null);
  const [routeResult, setRouteResult] = useState(null);
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [aqiUnavailable, setAqiUnavailable] = useState("");
  const [commuteResult, setCommuteResult] = useState(null);
  const [commuteLoading, setCommuteLoading] = useState(false);
  const [commuteError, setCommuteError] = useState("");
  const [routeLoading, setRouteLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [mapSelectionTarget, setMapSelectionTarget] = useState("destination");
  const requestId = useRef(0);
  const routeRequestId = useRef(0);
  const routeRequestInProgress = useRef(false);
  const routeSelectionTouched = useRef(false);
  const externalLocationKey = `${selectedLocation.latitude},${selectedLocation.longitude},${selectedLocation.name}`;
  const previousExternalLocationKey = useRef(externalLocationKey);
  const initialLocationLoaded = useRef(false);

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

  const loadLocationData = useCallback(async (selectedLocation, id) => {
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
        setAqiUnavailable(
          hasAqiValue(aqiResult.value.data)
            ? ""
            : "AQI data is unavailable for this location."
        );
      } else {
        setAqiUnavailable("AQI could not be loaded for this location.");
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

  const resetRouteResults = useCallback(() => {
    routeRequestId.current += 1;
    routeRequestInProgress.current = false;
    setRouteResult(null);
    setRouteLoading(false);
    setCommuteResult(null);
    setCommuteLoading(false);
    setCommuteError("");
    setSelectedRouteIndex(0);
    routeSelectionTouched.current = false;
  }, []);

  const selectLocation = useCallback(async (location) => {
    const normalizedLocation = normalizeMapLocation(location);
    if (!normalizedLocation) {
      setLocationError("Select a valid destination with latitude and longitude.");
      return;
    }

    resetRouteResults();
    const id = ++requestId.current;

    setSelected(normalizedLocation);
    setReading(null);
    setAqiUnavailable("");
    setWeather(null);
    setLocationError("");
    setSearchError("");
    setLoading(true);
    await loadLocationData(normalizedLocation, id);
  }, [loadLocationData, resetRouteResults]);

  useEffect(() => {
    const externalLocationChanged =
      previousExternalLocationKey.current !== externalLocationKey;
    previousExternalLocationKey.current = externalLocationKey;
    if (!initialLocationLoaded.current) {
      initialLocationLoaded.current = true;
      void selectLocation(
        normalizeMapLocation(selectedLocation) || DEFAULT_LOCATION
      );
    } else if (externalLocationChanged) {
      setOrigin(null);
      resetRouteResults();
      setMapSelectionTarget("destination");
      void selectLocation(
        normalizeMapLocation(selectedLocation) || DEFAULT_LOCATION
      );
    }
  }, [
    externalLocationKey,
    resetRouteResults,
    selectedLocation,
    selectLocation,
  ]);

  const selectOrigin = useCallback((location) => {
    const normalizedLocation = normalizeMapLocation(location);
    if (!normalizedLocation) {
      setLocationError("Select a valid starting point with latitude and longitude.");
      return false;
    }

    resetRouteResults();
    setOrigin(normalizedLocation);
    setMapSelectionTarget("destination");
    setLocationError("");
    setSearchError("");
    setQuery("");
    setSearchResults([]);
    return true;
  }, [resetRouteResults]);

  const clearRoute = () => {
    resetRouteResults();
    setOrigin(null);
    setMapSelectionTarget("origin");
    setLocationError("");
    setSearchError("");
    setQuery("");
    setSearchResults([]);
  };

  const selectMapPoint = (coordinates) => {
    if (mapSelectionTarget === "origin") {
      selectOrigin({
        ...coordinates,
        name: "Selected map starting point",
        source: "map",
      });
      return;
    }

    void selectLocation({
      ...coordinates,
      name: "Selected map destination",
      timezone:
        Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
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
      const response = await searchCities(query.trim(), selected);
      const cities = (response.data.cities || []).filter((city) =>
        normalizeMapLocation(city)
      );
      setSearchResults(cities);
      if (!cities.length) {
        setSearchError("No valid matching places were found.");
      }
    } catch (error) {
      setSearchError(
        error.response?.data?.details ||
          error.response?.data?.error ||
          "Could not search for that place."
      );
    } finally {
      setSearchLoading(false);
    }
  };

  const chooseCity = (city) => {
    const placeName = [
      city.name,
      city.locality,
      city.district,
      city.city,
      city.admin1,
      city.country,
    ].filter((value, index, values) => value && values.indexOf(value) === index)
      .join(", ");
    const location = normalizeMapLocation({
      ...city,
      name: placeName,
      source: "search",
    });
    if (!location) {
      setSearchError("That place suggestion did not include valid coordinates.");
      return;
    }

    setQuery("");
    setSearchResults([]);
    if (mapSelectionTarget === "origin") {
      selectOrigin(location);
    } else {
      void selectLocation(location);
    }
  };

  const useMyLocation = async () => {
    setLocationError("");
    setLocating(true);
    try {
      const position = await getCurrentBrowserPosition(
        window.navigator.geolocation,
        { maximumAge: 0 }
      );
      let address = {};
      let addressUnavailable = false;
      try {
        const response = await reverseGeocodeLocation(
          position.latitude,
          position.longitude
        );
        address = response.data?.location || {};
        addressUnavailable = !address.name;
      } catch (error) {
        console.warn(
          "Could not resolve the GPS location address:",
          error?.name || "RequestError"
        );
        addressUnavailable = true;
      }

      const currentLocation = {
        ...address,
        name: address.name || address.city || "My current location",
        latitude: position.latitude,
        longitude: position.longitude,
        timezone:
          address.timezone ||
          Intl.DateTimeFormat().resolvedOptions().timeZone ||
          "UTC",
        source: "device",
      };
      selectOrigin(currentLocation);
      if (addressUnavailable) {
        setLocationError(
          "GPS coordinates are available, but their address could not be resolved."
        );
      }
    } catch (error) {
      setLocationError(
        error?.message ||
          "Could not get your location. Select a point on the map instead."
      );
    } finally {
      setLocating(false);
    }
  };

  const calculateRoute = async () => {
    if (
      !isValidLocation(origin) ||
      !isValidLocation(selected) ||
      routeRequestInProgress.current
    ) {
      if (!isValidLocation(origin) || !isValidLocation(selected)) {
        setLocationError(
          "Choose a valid starting point and destination before showing a route."
        );
      }
      return;
    }

    const requestId = ++routeRequestId.current;
    const routeOrigin = { ...origin };
    const routeDestination = { ...selected };
    routeRequestInProgress.current = true;
    setRouteResult(null);
    setRouteLoading(true);
    setCommuteResult(null);
    setCommuteLoading(true);
    setCommuteError("");
    setLocationError("");
    setSelectedRouteIndex(0);
    routeSelectionTouched.current = false;

    getSmartCommuteRecommendation(routeOrigin, routeDestination)
      .then((response) => {
        if (requestId !== routeRequestId.current) return;
        setCommuteResult(response.data);
        if (
          !routeSelectionTouched.current &&
          response.data.recommendation_available &&
          Number.isInteger(response.data.recommended_route?.route_index)
        ) {
          setSelectedRouteIndex(response.data.recommended_route.route_index);
        }
      })
      .catch((error) => {
        if (requestId === routeRequestId.current) {
          setCommuteError(
            error.response?.data?.error ||
              "Could not evaluate smart commute options."
          );
        }
      })
      .finally(() => {
        if (requestId === routeRequestId.current) {
          setCommuteLoading(false);
        }
      });

    try {
      const response = await getDrivingRoute(routeOrigin, routeDestination);
      if (requestId !== routeRequestId.current) return;
      const rawRoutes =
        Array.isArray(response.data.routes) && response.data.routes.length
          ? response.data.routes
          : [response.data];
      const validRoutes = rawRoutes
        .filter(
          (item) =>
            isValidRouteGeometry(item?.geometry) &&
            Number.isFinite(item.distance_meters) &&
            item.distance_meters > 0 &&
            Number.isFinite(item.duration_seconds) &&
            item.duration_seconds > 0
        )
        .map((item, index) => ({ ...item, route_index: index }));
      if (!validRoutes.length) {
        throw new Error(
          "The routing provider returned no valid road geometry."
        );
      }

      setRouteResult({
        originKey: `${routeOrigin.latitude},${routeOrigin.longitude}`,
        destinationKey:
          `${routeDestination.latitude},${routeDestination.longitude}`,
        data: { ...response.data, routes: validRoutes },
        error: "",
      });
    } catch (error) {
      if (requestId === routeRequestId.current) {
        setRouteResult({
          originKey: `${routeOrigin.latitude},${routeOrigin.longitude}`,
          destinationKey:
            `${routeDestination.latitude},${routeDestination.longitude}`,
          data: null,
          error:
            error.response?.data?.error ||
            error.message ||
            "Could not calculate a driving route.",
        });
      }
    } finally {
      if (requestId === routeRequestId.current) {
        routeRequestInProgress.current = false;
        setRouteLoading(false);
      }
    }
  };

  const selectedPosition = useMemo(
    () => selected ? [selected.latitude, selected.longitude] : null,
    [selected]
  );
  const originPosition = useMemo(
    () => origin ? [origin.latitude, origin.longitude] : null,
    [origin]
  );
  const routeBoundsPositions = useMemo(
    () => [originPosition, selectedPosition],
    [originPosition, selectedPosition]
  );
  const routeCards = useMemo(
    () => {
      const sourceRoutes = route?.routes?.length
        ? route.routes.map((item, index) => ({ ...item, route_index: index }))
        : route?.geometry
          ? [{ ...route, route_index: 0 }]
          : commuteResult?.route_comparisons?.length
            ? commuteResult.route_comparisons
          : commuteResult?.recommended_route?.geometry
            ? [commuteResult.recommended_route]
            : [];
      return getRouteCards(
        sourceRoutes,
        commuteResult?.route_comparisons || [],
        commuteResult?.route_aqi_samples || []
      );
    },
    [commuteResult, route]
  );
  const activeRouteIndex = routeCards.some(
    (item) => item.route_index === selectedRouteIndex
  )
    ? selectedRouteIndex
    : routeCards[0]?.route_index;
  const selectedRoute =
    routeCards.find((item) => item.route_index === activeRouteIndex) ||
    routeCards[0] ||
    null;
  const selectedAqiCategory = getAqiCategory(reading?.us_aqi);
  const availablePollutants = getAvailablePollutants(reading);
  const selectedMarkerIcon = getAqiMarkerIcon(reading?.us_aqi);

  useEffect(() => {
    if (!onLocationContextChange) return;

    if (!selected) {
      onLocationContextChange("");
      return;
    }

    const context = [`Selected place: ${selected.name}.`];
    if (hasAqiValue(reading)) {
      const pollutants = Object.entries(reading.pollutants || {})
        .map(([name, value]) => {
          const assessment = reading.pollutant_assessments?.[name];
          const interpretation = assessment?.level
            ? ` — ${assessment.level}`
            : "";
          return `${assessment?.name || name.replaceAll("_", " ")} ${value} µg/m³${interpretation}`;
        })
        .join(", ");
      context.push(
        `Current air quality estimate: AQI ${reading.us_aqi} (${getAqiCategory(reading.us_aqi)?.label}). ${pollutants ? `Pollutants: ${pollutants}.` : ""}`
      );
    }
    if (weather) {
      context.push(
        `Current weather: ${getWeatherDescription(weather.weather_code)}, ${weather.temperature_2m}°C, precipitation ${weather.precipitation} mm, humidity ${weather.relative_humidity_2m}%, wind ${weather.wind_speed_10m} km/h.`
      );
    }
    if (origin && selectedRoute) {
      context.push(
        `Selected driving route ${getRouteLabel(selectedRoute)} from ${origin.name} to ${selected.name}: about ${formatDuration(selectedRoute.duration_seconds)}, ${formatDistance(selectedRoute.distance_meters)}. ${route?.duration_basis || "OSRM duration estimate; live traffic is not included."}`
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
    selectedRoute,
    weather,
  ]);

  return (
    <section className="area-map-panel" aria-label="Local air quality map">
      <div className="area-map-heading">
        <div>
          <h2>Live Conditions And Route</h2>
          <p>Choose a start and destination using search, the map, or your current location.</p>
        </div>
        <button
          type="button"
          className="refresh-button"
          onClick={useMyLocation}
          disabled={locating}
        >
          <LocateFixed size={16} />
          {locating
            ? "Finding your location..."
            : origin?.source === "device"
              ? "Refresh My Location"
              : "Use my location as start"}
        </button>
      </div>

      <div className="area-map-point-controls" role="group" aria-label="Choose which route point to set">
        <span>Next map click or place search sets:</span>
        <button
          type="button"
          aria-pressed={mapSelectionTarget === "origin"}
          onClick={() => {
            setMapSelectionTarget("origin");
            setQuery("");
            setSearchResults([]);
            setSearchError("");
          }}
        >
          Starting point
        </button>
        <button
          type="button"
          aria-pressed={mapSelectionTarget === "destination"}
          onClick={() => {
            setMapSelectionTarget("destination");
            setQuery("");
            setSearchResults([]);
            setSearchError("");
          }}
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

      <div className="area-map-route-actions">
        <p>
          <strong>Starting point:</strong> {origin?.name || "Not selected"}
          {" · "}
          <strong>Destination:</strong> {selected?.name || "Not selected"}
        </p>
        <button
          type="button"
          className="refresh-button"
          disabled={
            !isValidLocation(origin) ||
            !isValidLocation(selected) ||
            routeLoading
          }
          onClick={() => { void calculateRoute(); }}
        >
          {routeLoading ? "Finding road route…" : "Show route"}
        </button>
        {origin && (
          <button
            type="button"
            className="button-quiet"
            onClick={clearRoute}
          >
            Clear route
          </button>
        )}
      </div>

      <div className="aqi-map-legend" aria-label="US AQI category legend">
        {AQI_CATEGORIES.map((category) => (
          <span key={category.key}>
            <i style={{ "--aqi-category-color": category.color }} />
            {category.minimum}–{category.maximum} · {category.label}
          </span>
        ))}
        <span>
          <i className="aqi-map-legend-unavailable" />
          Grey · AQI unavailable
        </span>
        <small>
          Route colors use returned forecast samples at model grid-cell
          locations, not street-level readings.
        </small>
      </div>

      <div className="area-map" aria-label="Interactive OpenStreetMap">
        <MapContainer
          center={selectedPosition || CITY_CENTER}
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
          {selectedRoute && (
            <RouteBounds
              geometry={selectedRoute.geometry}
              positions={routeBoundsPositions}
            />
          )}
          {routeCards.map((routeCard) => {
            const isSelected =
              routeCard.route_index === activeRouteIndex ||
              (routeCards.length === 1 &&
                selectedRoute?.route_index === routeCard.route_index);
            const aqiSegments = getRouteAqiSegments(routeCard);
            const routeSegments = aqiSegments.length
              ? aqiSegments
              : [{
                  geometry: routeCard.geometry,
                  category: null,
                  aqi: null,
                  sample: null,
                }];
            return (
              routeSegments.map((segment, segmentIndex) => (
                <Polyline
                  key={`route-${routeCard.route_index}-${segmentIndex}`}
                  positions={segment.geometry.map(
                    ([longitude, latitude]) => [latitude, longitude]
                  )}
                  pathOptions={{
                    color: segment.category?.color || "#64748b",
                    weight: isSelected ? 7 : 5,
                    opacity: isSelected ? 0.95 : 0.62,
                  }}
                  eventHandlers={{
                    click: (event) => {
                      L.DomEvent.stopPropagation(event.originalEvent);
                      routeSelectionTouched.current = true;
                      setSelectedRouteIndex(routeCard.route_index);
                    },
                  }}
                >
                  <Popup>
                    <RouteSegmentDetails segment={segment} />
                  </Popup>
                </Polyline>
              ))
            );
          })}
          {originPosition && (
            <Marker position={originPosition} icon={originMarkerIcon}>
              <Popup>Starting point: {origin.name}</Popup>
            </Marker>
          )}
          {selectedPosition && (
            <Marker position={selectedPosition} icon={selectedMarkerIcon}>
              <Popup>
                <strong>{selected.name}</strong>
                {hasAqiValue(reading) ? (
                  <>
                    <div>
                      <span
                        aria-hidden="true"
                        style={{ color: selectedAqiCategory.color }}
                      >
                        ●{" "}
                      </span>
                      AQI {reading.us_aqi} · {selectedAqiCategory.label}
                    </div>
                    <div>{reading.measurement_basis || "Regional model estimate, not a station measurement."}</div>
                    <div>Source: {reading.data_source || "Not provided"}</div>
                    <div>
                      Updated: {formatReadingTimestamp(reading.timestamp, reading.timezone)}
                    </div>
                    {availablePollutants.length > 0 && (
                      <div>
                        Pollutants:{" "}
                        {availablePollutants
                          .map(([name, value]) => {
                            const pollutantName =
                              reading.pollutant_assessments?.[name]?.name ||
                              name.replaceAll("_", " ");
                            return `${pollutantName} ${Number(value).toLocaleString(undefined, {
                              maximumFractionDigits: 2,
                            })} µg/m³`;
                          })
                          .join(", ")}
                      </div>
                    )}
                  </>
                ) : (
                  <div>{loading ? "Loading AQI…" : aqiUnavailable || "AQI unavailable; no category color applied."}</div>
                )}
              </Popup>
            </Marker>
          )}
        </MapContainer>
      </div>

      <p className="area-map-privacy">
        AQI is a regional grid-cell model estimate, not a street-level reading.
        Route colors reflect only available sampled forecasts, not every road
        segment. AQI-hours is a comparative estimate, not inhaled dose. Route
        times are estimates without live traffic.
      </p>
      <details className="area-map-data-details">
        <summary>About map data</summary>
        <p>
          OpenStreetMap provides map tiles and OSRM road geometries, road names
          when available, distance, and duration estimates without live traffic.
          The selected-point reading comes from Open-Meteo. Route colors use
          only available AIGuard forecast samples based on Open-Meteo inputs at
          route points; these are regional model estimates, not street-level
          measurements. Pollutant inputs are not future pollutant forecasts.
          No area-wide AQI grid or heatmap is available.
        </p>
      </details>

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
                  {hasAqiValue(reading) ? (
                    <strong>AQI {reading.us_aqi} · {selectedAqiCategory.label}</strong>
                  ) : (
                    <strong>AQI unavailable</strong>
                  )}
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
          {!loading && !hasAqiValue(reading) && (
            <p className="area-map-missing-data">
              {aqiUnavailable || "AQI data is unavailable for this location; no AQI category marker is shown."}
            </p>
          )}
          {hasAqiValue(reading) && (
            <div className="area-map-reading-meta">
              <span>Source: {reading.data_source || "Not provided"}</span>
              <span>
                Updated: {formatReadingTimestamp(reading.timestamp, reading.timezone)}
              </span>
              <span>
                {reading.measurement_basis || "Regional model estimate; not a station measurement."}
              </span>
              {reading.data_status && <span>Data status: {reading.data_status}</span>}
            </div>
          )}
          {reading && <p>{reading.health_message}</p>}
          {origin && (
            <div className="area-route-summary" aria-live="polite">
              <strong>Route from {origin.name}</strong>
              {routeLoading && <span>Calculating road route...</span>}
              {route && (
                <span>
                  {selectedRoute && (
                    <>
                      {getRouteLabel(selectedRoute)}:{" "}
                      {formatDuration(selectedRoute.duration_seconds)} ·{" "}
                      {formatDistance(selectedRoute.distance_meters)}
                    </>
                  )}
                  {" "}· OSRM road-network duration estimate; no live traffic
                </span>
              )}
              {routeError && <span role="alert">{routeError}</span>}
            </div>
          )}
          {origin && routeCards.length > 0 && (
            <div className="area-route-alternatives" aria-label="Available route alternatives">
              <strong>Driving route alternatives</strong>
              <div className="area-route-cards">
                {routeCards.map((routeCard) => {
                  const isSelected =
                    routeCard.route_index === activeRouteIndex ||
                    (routeCards.length === 1 &&
                      selectedRoute?.route_index === routeCard.route_index);
                  const isRecommended =
                    commuteResult?.recommendation_available &&
                    commuteResult.recommended_route?.route_index === routeCard.route_index;
                  return (
                    <button
                      type="button"
                      key={`route-card-${routeCard.route_index}`}
                      className="area-route-card"
                      aria-pressed={isSelected}
                      onClick={() => {
                        routeSelectionTouched.current = true;
                        setSelectedRouteIndex(routeCard.route_index);
                      }}
                    >
                      <span className="area-route-card-heading">
                        <strong>{getRouteLabel(routeCard)}</strong>
                        {isRecommended && (
                          <span>
                            Recommended for the estimated conditions and timing
                          </span>
                        )}
                      </span>
                      <span>
                        {formatDuration(routeCard.duration_seconds)} ·{" "}
                        {formatDistance(routeCard.distance_meters)}
                      </span>
                      {!routeCard.road_names?.length && (
                        <span>Road names unavailable from routing data.</span>
                      )}
                      {routeCard.comparison && (
                        <span>
                          Sampled route AQI:{" "}
                          {routeCard.comparison.journey_conditions
                            .map((condition) => {
                              const category = getAqiCategory(
                                condition.predicted_us_aqi
                              );
                              return category
                                ? `${Math.round(condition.predicted_us_aqi)} (${category.label})`
                                : null;
                            })
                            .filter(Boolean)
                            .join(" · ")}
                          {" "}· estimated {routeCard.comparison.estimated_aqi_hours} AQI-hours
                        </span>
                      )}
                      {routeCard.aqiSamples?.length > 0 && (
                        <span>
                          Route sample AQI:{" "}
                          {routeCard.aqiSamples
                            .map((sample) => {
                              const category = getAqiCategory(
                                sample.predicted_us_aqi
                              );
                              return category
                                ? `${Math.round(sample.predicted_us_aqi)} (${category.label})`
                                : "Unavailable";
                            })
                            .join(" · ")}
                        </span>
                      )}
                      {isRecommended && commuteResult?.reason && (
                        <span>{commuteResult.reason}</span>
                      )}
                    </button>
                  );
                })}
              </div>
              {!commuteLoading && commuteResult && routeCards.length > 1 &&
                !routeCards.some((item) => item.comparison) && (
                <small>
                  Route AQI comparison is unavailable because sampled forecasts do not
                  cover multiple alternatives.
                </small>
              )}
              {!commuteLoading && commuteResult && routeCards.length === 1 &&
                !routeCards[0].comparison && (
                <small>
                  Only one route is available; route AQI comparison is not supported.
                </small>
              )}
            </div>
          )}
          {origin && (
            <div className="smart-commute-summary" aria-live="polite">
              <strong>Smart commute recommendation</strong>
              {commuteLoading && <span>Evaluating forecast departure times and routes...</span>}
              {commuteError && <span role="alert">{commuteError}</span>}
              {!commuteLoading &&
                commuteResult &&
                !commuteResult.recommendation_available && (
                  <span>{commuteResult.reason}</span>
                )}
              {!commuteLoading && commuteResult?.recommendation_available && (
                <>
                  <span>
                    <strong>Recommended departure:</strong>{" "}
                    {formatCommuteTime(commuteResult.recommended_departure_time)}
                  </span>
                  <span>
                    <strong>Route:</strong>{" "}
                    {getRouteLabel(
                      routeCards.find(
                        (item) =>
                          item.route_index ===
                          commuteResult.recommended_route.route_index
                      ) || commuteResult.recommended_route
                    )}
                    {commuteResult.better_route_available
                      ? " (lower estimated AQI-hours among sampled alternatives)"
                      : " (route with sufficient forecast data)"}
                  </span>
                  <span>
                    {formatDuration(commuteResult.estimated_journey_duration_seconds)} ·
                    estimated exposure {commuteResult.estimated_aqi_hours} AQI-hours
                  </span>
                  <span>{commuteResult.reason}</span>
                  {commuteResult.better_route_available &&
                  routeCards.filter((item) => item.comparison).length > 1 ? (
                    <span>
                      <strong>Time / exposure trade-off:</strong> {commuteResult.route_tradeoff}
                    </span>
                  ) : null}
                  {commuteResult.journey_conditions?.length > 0 && (
                    <span>
                      Forecast AQI along the journey:{" "}
                      {commuteResult.journey_conditions
                        .map((item) => `AQI ${item.predicted_us_aqi}`)
                        .join(" → ")}
                    </span>
                  )}
                  <details className="smart-commute-details">
                    <summary>Planning basis and limitations</summary>
                    {commuteResult.profile_considered && (
                      <p>{commuteResult.profile_adjustment}</p>
                    )}
                    <p>
                      Activity: {commuteResult.activity_considered}; AQI planning
                      boundary: {commuteResult.activity_threshold_aqi}.
                      {commuteResult.activity_schedule_considered
                        ? ` ${commuteResult.activity_schedule_conflicts} overlap(s) with today's saved schedule.`
                        : ""}
                    </p>
                    {commuteResult.alternative_departures?.length > 0 && (
                      <div className="smart-commute-routes">
                        <strong>Other forecast-based options</strong>
                        {commuteResult.alternative_departures.slice(0, 3).map((item) => (
                          <span key={`${item.route_index}-${item.departure_time}`}>
                            Route {item.route_index + 1}, depart{" "}
                            {formatCommuteTime(item.departure_time)}:{" "}
                            {formatDuration(item.duration_seconds)}, estimated{" "}
                            {item.estimated_aqi_hours} AQI-hours
                          </span>
                        ))}
                      </div>
                    )}
                    <small>{commuteResult.estimated_exposure_basis}</small>
                    {commuteResult.limitations?.map((limitation) => (
                      <small key={limitation}>{limitation}</small>
                    ))}
                  </details>
                </>
              )}
              {!commuteLoading && commuteResult && !commuteResult.recommendation_available && (
                <>
                  <span>{commuteResult.reason}</span>
                  <small>{commuteResult.data_availability}</small>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default AreaMap;
