import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useNavigationType } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  Clock3,
  LocateFixed,
  MapPin,
  RefreshCw,
} from "lucide-react";

import AreaMap from "../components/AreaMap";
import AIGuardChat from "../components/AIGuardChat";
import EmailVerificationReminder from "../components/EmailVerificationReminder";
import ProfileCompletionPrompt from "../components/ProfileCompletionPrompt";
import ErrorState from "../components/ui/ErrorState";
import LoadingState from "../components/ui/LoadingState";
import PollutantCards from "../components/PollutantCards";
import ForecastChart from "../components/ForecastChart";
import LineSeriesChart from "../components/ui/LineSeriesChart";
import ValueBarChart from "../components/ui/ValueBarChart";
import Recommendations from "../components/Recommendations";
import { useAuth } from "../contexts/useAuth";
import { useUserPreferences } from "../contexts/user-preferences-context";
import { buildLocationContext } from "../utils/location";
import { getAqiMeta, POLLUTANT_ITEMS } from "../utils/aqi";
import {
  calculateEstimatedExposure,
  parseOutdoorExposureHours,
} from "../utils/pollutionSimulator";
import { findRecommendedActivitySlots } from "../utils/activityPlanner";
import {
  getPersonalizedActivityThreshold,
  getPersonalizedAlerts,
  getCurrentAQI,
  getForecast,
  getRelevantPollutants,
  getPollutionTrends,
} from "../services/api";

function getGreeting(hour) {
  if (hour < 12) return "Good Morning";
  if (hour < 17) return "Good Afternoon";
  return "Good Evening";
}

function formatTime(dateString, timeZone) {
  const date = new Date(dateString);
  if (!Number.isFinite(date.getTime())) return "Time unavailable";
  return date.toLocaleTimeString("en-IN", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatDate(dateString, timeZone) {
  const date = new Date(dateString);
  if (!Number.isFinite(date.getTime())) return "Date unavailable";
  return date.toLocaleDateString("en-IN", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatTimestamp(dateString) {
  const date = new Date(dateString);
  if (!Number.isFinite(date.getTime())) return "Unavailable";
  return date.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatActivityName(activity) {
  const labels = {
    walking: "Walking",
    running: "Running",
    cycling: "Cycling",
    outdoor_work: "Outdoor Work",
  };
  return labels[activity] || activity.replace(/_/g, " ");
}

function Dashboard() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const dashboardMounted = useRef(false);
  const dashboardRequestId = useRef(0);
  const [current, setCurrent] = useState(null);
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const [forecast, setForecast] = useState([]);
  const [forecastTimeZone, setForecastTimeZone] = useState("UTC");
  const [trends, setTrends] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [currentFetchedAt, setCurrentFetchedAt] = useState(null);
  const [currentDataError, setCurrentDataError] = useState("");
  const [exposureHoursDraft, setExposureHoursDraft] = useState(null);
  const [exposureSaveError, setExposureSaveError] = useState("");
  const [exposureSaveMessage, setExposureSaveMessage] = useState("");
  const [savingExposureHours, setSavingExposureHours] = useState(false);
  const [error, setError] = useState("");
  const [currentGuidanceState, setCurrentGuidanceState] = useState({
    current: null,
    data: null,
    error: "",
  });
  const [relevantPollutants, setRelevantPollutants] = useState([]);
  const [activityBoundaryState, setActivityBoundaryState] = useState({
    profile: null,
    requestKey: "",
    data: null,
    error: "",
  });
  const [mapLocationContext, setMapLocationContext] = useState("");
  const { user } = useAuth();
  const {
    healthProfile,
    selectedLocation,
    selectedLocationSource,
    currentLocationActive,
    airQualityLocationLoading,
    airQualityLocationError,
    activityPreferences,
    activityPreferencesLoading,
    healthProfileLoading,
    healthProfileError,
    saveHealthProfile,
    profilePromptDismissed,
    profileCompletionLoading,
    profileCompletionError,
  } = useUserPreferences();
  const prefersReducedMotion = useReducedMotion();

  useLayoutEffect(() => {
    if (!dashboardMounted.current) {
      dashboardMounted.current = true;
      if (!location.hash && navigationType !== "POP") {
        window.scrollTo({ top: 0, behavior: "instant" });
      }
      return;
    }

    if (
      navigationType !== "POP" &&
      location.pathname === "/dashboard" &&
      !location.hash
    ) {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [location.hash, location.key, location.pathname, navigationType]);

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadDashboard = useCallback(async (location) => {
    const requestId = ++dashboardRequestId.current;
    try {
      setLoading(true);
      setRefreshing(false);
      setError("");
      setCurrent(null);
      setCurrentFetchedAt(null);
      setCurrentDataError("");

      const results = await Promise.allSettled([
        getCurrentAQI(location),
        getForecast(location),
        getPollutionTrends(undefined, undefined, location),
      ]);
      if (requestId !== dashboardRequestId.current) return;
      const labels = ["current AQI", "forecast", "pollution trends"];
      const failures = [];

      results.forEach((result, index) => {
        if (result.status === "rejected") {
          failures.push(labels[index]);
          return;
        }

        const { data } = result.value;
        if (index === 0) {
          setCurrent(data);
          setCurrentFetchedAt(new Date());
          setCurrentDataError("");
        }
        if (index === 1) {
          setForecast(data.forecast || []);
          const timeZone =
            data.timezone && data.timezone !== "auto"
              ? data.timezone
              : location.timezone;
          setForecastTimeZone(timeZone && timeZone !== "auto" ? timeZone : "UTC");
        }
        if (index === 2) setTrends(data);
      });

      if (failures.length > 0) {
        setError(
          `Unable to load ${failures.join(", ")}. Other dashboard data is still available.`
        );
      }
      if (results[0].status === "rejected") {
        setCurrentDataError("Could not load current pollutant data.");
      }
      setLastUpdated(new Date());
    } catch (err) {
      if (requestId !== dashboardRequestId.current) return;
      console.error("Dashboard API error:", err);
      setError("Unable to load air quality data. Please check your backend.");
    } finally {
      if (requestId === dashboardRequestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (airQualityLocationLoading || healthProfileLoading) return undefined;
    const timer = window.setTimeout(() => {
      void loadDashboard(selectedLocation);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      dashboardRequestId.current += 1;
    };
  }, [
    airQualityLocationLoading,
    healthProfileLoading,
    loadDashboard,
    selectedLocation,
  ]);

  const refreshData = useCallback(async () => {
    const requestId = ++dashboardRequestId.current;
    try {
      setRefreshing(true);
      setError("");

      const results = await Promise.allSettled([
        getCurrentAQI(selectedLocation),
        getForecast(selectedLocation),
      ]);
      if (requestId !== dashboardRequestId.current) return;

      if (results[0].status === "fulfilled") {
        setCurrent(results[0].value.data);
        setCurrentFetchedAt(new Date());
        setCurrentDataError("");
      } else {
        setCurrentDataError("Could not refresh current pollutant data.");
      }
      if (results[1].status === "fulfilled") {
        setForecast(results[1].value.data.forecast || []);
        const timeZone =
          results[1].value.data.timezone &&
          results[1].value.data.timezone !== "auto"
            ? results[1].value.data.timezone
            : selectedLocation.timezone;
        setForecastTimeZone(
          timeZone && timeZone !== "auto" ? timeZone : "UTC"
        );
      }
      const failedRequests = results.flatMap((result, index) =>
        result.status === "rejected" ? [index === 0 ? "current AQI" : "forecast"] : []
      );
      if (failedRequests.length > 0) {
        throw new Error(`Unable to refresh ${failedRequests.join(" and ")}.`);
      }
      setLastUpdated(new Date());
    } catch (err) {
      if (requestId !== dashboardRequestId.current) return;
      console.error("Refresh error:", err);
      setError(err.message || "Unable to refresh air quality data.");
    } finally {
      if (requestId === dashboardRequestId.current) setRefreshing(false);
    }
  }, [selectedLocation]);

  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") void refreshData();
    };
    const refreshIfStaleOnReturn = () => {
      if (
        document.visibilityState === "visible" &&
        currentFetchedAt &&
        Date.now() - currentFetchedAt.getTime() >= 60 * 60 * 1000
      ) {
        void refreshData();
      }
    };
    const interval = window.setInterval(refreshIfVisible, 60 * 60 * 1000);
    document.addEventListener("visibilitychange", refreshIfStaleOnReturn);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshIfStaleOnReturn);
    };
  }, [currentFetchedAt, refreshData]);

  const aqi = current?.us_aqi;
  const meta = getAqiMeta(aqi);
  const numericAqi = Number(aqi);
  const aqiAvailable = Number.isFinite(numericAqi);
  const savedSchedule = activityPreferences?.schedule?.[0];
  const activity = savedSchedule?.activity || activityPreferences?.activity || "walking";
  const durationMinutes =
    Number(savedSchedule?.duration_minutes) ||
    Number(activityPreferences?.duration) * 60 ||
    30;
  const activityBoundaryRequestKey = `${activity}:${durationMinutes}`;
  const activityBoundaryMatches =
    activityBoundaryState.profile === healthProfile &&
    activityBoundaryState.requestKey === activityBoundaryRequestKey;
  const activityThreshold = activityBoundaryMatches
    ? activityBoundaryState.data
    : null;

  const saveExposureHours = async () => {
    const hours = parseOutdoorExposureHours(exposureHours);
    if (hours === null) {
      setExposureSaveError("Enter a value between 0 and 24 hours.");
      setExposureSaveMessage("");
      return;
    }

    setSavingExposureHours(true);
    setExposureSaveError("");
    setExposureSaveMessage("");
    try {
      await saveHealthProfile({
        ...healthProfile,
        exposure_hours: hours,
      });
      setExposureSaveMessage("Outdoor hours saved to your profile.");
    } catch (requestError) {
      console.error("Could not save expected outdoor hours:", requestError);
      setExposureSaveError(
        requestError.response?.data?.error ||
          "Could not save outdoor hours. Please try again."
      );
    } finally {
      setSavingExposureHours(false);
    }
  };
  const activityThresholdError = activityBoundaryMatches
    ? activityBoundaryState.error
    : "";
  const activityThresholdLoading =
    !healthProfileLoading &&
    !activityPreferencesLoading &&
    !activityBoundaryMatches;
  const currentGuidanceMatches = currentGuidanceState.current === current;
  const currentPersonalizedGuidance = currentGuidanceMatches
    ? currentGuidanceState.data
    : null;
  const currentGuidanceError = currentGuidanceMatches
    ? currentGuidanceState.error
    : "";
  const profileSpecificAlert = currentPersonalizedGuidance?.alerts?.find(
    (alert) => alert.id === "personal-profile-guidance"
  );
  const circumference = 2 * Math.PI * 53;
  const gaugeProgress = aqiAvailable
    ? Math.min(numericAqi / 300, 1) * circumference
    : 0;
  const pollutantChartData = POLLUTANT_ITEMS.map((item) => ({
    label: item.name,
    value: Number(current?.pollutants?.[item.key]),
  })).filter((item) => Number.isFinite(item.value));

  const forecastStats = useMemo(() => {
    const values = forecast
      .map((item) => Number(item.predicted_us_aqi))
      .filter(Number.isFinite);
    if (!values.length) return null;
    return {
      high: Math.max(...values),
      low: Math.min(...values),
    };
  }, [forecast]);

  useEffect(() => {
    let active = true;
    if (healthProfileLoading || activityPreferencesLoading) {
      return () => { active = false; };
    }

    getPersonalizedActivityThreshold(activity, durationMinutes)
      .then((response) => {
        if (active) {
          setActivityBoundaryState({
            profile: healthProfile,
            requestKey: activityBoundaryRequestKey,
            data: response.data,
            error: "",
          });
        }
      })
      .catch((requestError) => {
        if (!active) return;
        console.error("Could not load dashboard activity boundary:", requestError);
        setActivityBoundaryState({
          profile: healthProfile,
          requestKey: activityBoundaryRequestKey,
          data: null,
          error:
            requestError.response?.data?.error ||
            "Unable to load account-based activity guidance.",
        });
      });

    return () => { active = false; };
  }, [
    activity,
    activityBoundaryRequestKey,
    activityPreferencesLoading,
    durationMinutes,
    healthProfile,
    healthProfileLoading,
  ]);

  useEffect(() => {
    let active = true;
    if (healthProfileLoading) return () => { active = false; };
    getRelevantPollutants()
      .then((response) => {
        if (active) setRelevantPollutants(response.data.pollutants || []);
      })
      .catch((requestError) => {
        if (!active) return;
        console.error("Could not load profile-relevant pollutants:", requestError);
      });
    return () => { active = false; };
  }, [healthProfile, healthProfileLoading]);

  useEffect(() => {
    let active = true;
    if (!Number.isFinite(Number(current?.us_aqi))) return () => { active = false; };
    getPersonalizedAlerts(current.us_aqi, current.pollutants || {})
      .then((response) => {
        if (active) {
          setCurrentGuidanceState({
            current,
            data: response.data,
            error: "",
          });
        }
      })
      .catch((requestError) => {
        if (!active) return;
        console.error("Could not load profile-aware current AQI guidance:", requestError);
        setCurrentGuidanceState({
          current,
          data: null,
          error:
            requestError.response?.data?.error ||
            "Profile-aware AQI guidance is unavailable.",
        });
      });
    return () => { active = false; };
  }, [current, healthProfile]);

  const bestWindow = useMemo(() => {
    if (
      !forecast.length ||
      !Number.isFinite(activityThreshold?.recommended_aqi_threshold)
    ) return null;
    try {
      return findRecommendedActivitySlots(forecast, {
        durationMinutes,
        threshold: activityThreshold.recommended_aqi_threshold,
        limit: 1,
        now: currentTime,
        restrictToToday: true,
        timeZone: forecastTimeZone,
      }).slots[0] || null;
    } catch (planningError) {
      console.error("Could not calculate a suitable activity window:", planningError);
      return null;
    }
  }, [activityThreshold, currentTime, durationMinutes, forecast, forecastTimeZone]);

  const exposureHours =
    exposureHoursDraft ??
    (healthProfile?.exposure_hours == null
      ? ""
      : String(healthProfile.exposure_hours));
  const exposureHoursValue = parseOutdoorExposureHours(exposureHours);
  const exposureDuration =
    exposureHoursValue === null ? null : exposureHoursValue * 60;
  const pm25Concentration = typeof current?.pollutants?.pm2_5 === "number" &&
    Number.isFinite(current.pollutants.pm2_5) &&
    current.pollutants.pm2_5 >= 0
    ? current.pollutants.pm2_5
    : null;
  const pm10Concentration = typeof current?.pollutants?.pm10 === "number" &&
    Number.isFinite(current.pollutants.pm10) &&
    current.pollutants.pm10 >= 0
    ? current.pollutants.pm10
    : null;
  const pm25Estimate = exposureDuration === 0
    ? (pm25Concentration === null ? null : 0)
    : exposureDuration === null
      ? null
      : calculateEstimatedExposure(pm25Concentration, exposureDuration);
  const pm25Exposure = pm25Estimate;
  const pm10Estimate = exposureDuration === 0
    ? (pm10Concentration === null ? null : 0)
    : exposureDuration === null
      ? null
      : calculateEstimatedExposure(pm10Concentration, exposureDuration);
  const pm10Exposure = pm10Estimate;

  if (loading || healthProfileLoading || profileCompletionLoading) {
    return <LoadingState message="Preparing your air quality briefing..." />;
  }

  const profileIsComplete = Boolean(
    healthProfile?.full_name?.trim() &&
    Number.isInteger(healthProfile?.exact_age) &&
    healthProfile.exact_age >= 1 &&
    healthProfile?.main_location?.name
  );
  const showProfilePrompt =
    !profileIsComplete &&
    !profilePromptDismissed &&
    !healthProfileError &&
    !profileCompletionError;

  return (
    <div className="today-page">
      {showProfilePrompt && <ProfileCompletionPrompt user={user} />}
      <div className="today-page-heading">
        <div>
          <p className="eyebrow">Your Daily Air Briefing</p>
          <h1>{getGreeting(new Date().getHours())}{user?.name ? `, ${user.name.split(" ")[0]}` : ""}.</h1>
          <p>Air-quality estimates, forecasts, and guidance for your selected location.</p>
        </div>
        <button
          className="refresh-button"
          onClick={refreshData}
          disabled={refreshing}
          type="button"
        >
          <RefreshCw size={16} className={refreshing ? "spinning" : ""} />
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      <EmailVerificationReminder />
      <ErrorState message={error} />
      {airQualityLocationError && (
        <p className="error-message" role="status">
          {airQualityLocationError} Using the Bengaluru fallback for monitoring.
        </p>
      )}
      {(healthProfileError || profileCompletionError) && (
        <p className="health-error" role="alert">
          {healthProfileError && `${healthProfileError} Profile & Settings remain available.`}
          {healthProfileError && profileCompletionError && " "}
          {profileCompletionError}
        </p>
      )}

      <motion.section
        className="today-hero"
        initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: "easeOut" }}
        aria-labelledby="today-hero-title"
      >
        <div className="today-hero-copy">
          <div className="today-location-line">
            <MapPin size={15} aria-hidden="true" />
            <span>
              {[current?.city || selectedLocation.name, current?.admin1 || selectedLocation.admin1, current?.country || selectedLocation.country]
                .filter(Boolean)
                .join(", ")}
            </span>
            {selectedLocationSource === "fallback" && (
              <span className="today-location-fallback">Bengaluru fallback</span>
            )}
            <span
              className={`today-location-status ${
                currentLocationActive ? "today-location-status--active" : ""
              }`}
              role="status"
            >
              <LocateFixed size={14} aria-hidden="true" />
              {currentLocationActive
                ? "Live Location Enabled"
                : "Enable Current Location"}
            </span>
            {selectedLocationSource === "manual" && (
              <span className="today-location-fallback">Manually Selected Location</span>
            )}
            <span className="today-location-separator" aria-hidden="true">·</span>
            <span>
              {new Date().toLocaleDateString("en-IN", {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            </span>
          </div>
          <p className="today-hero-kicker">AIR QUALITY, MADE PERSONAL</p>
          <h2 id="today-hero-title">Air Quality for Your Day</h2>
          <p className="today-hero-message">
            {current?.health_message ||
              "Your air-quality briefing will appear when data is available."}
          </p>
          {profileSpecificAlert && (
            <p className="today-personalized-guidance">
              {profileSpecificAlert.message} {profileSpecificAlert.advice}
            </p>
          )}
          {currentPersonalizedGuidance && (
            <small className="today-guidance-status">
              {currentPersonalizedGuidance.guidance_type === "personalized"
                ? "Guidance considers relevant saved profile details."
                : "General guidance; complete essential profile details for personalization."}
            </small>
          )}
          {currentGuidanceError && (
            <p className="error-message" role="alert">{currentGuidanceError}</p>
          )}
          <div className="today-hero-actions">
            <Link to="/activity-planner" className="button-primary">
              Plan an activity <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <Link to="/hotspots" className="button-quiet">
              Explore the map
            </Link>
          </div>
          <div className="today-updated">
            <Clock3 size={14} aria-hidden="true" />
            <span>
              Updated{" "}
              {current?.timestamp
                ? formatTime(current.timestamp)
                : lastUpdated?.toLocaleTimeString("en-IN", {
                    hour: "numeric",
                    minute: "2-digit",
                  }) || "—"}
            </span>
            <span aria-hidden="true">·</span>
            <span>Source: {current?.data_source || "Unavailable"}</span>
            {current?.data_status === "stale" && (
              <span role="status">Last available model update is stale</span>
            )}
          </div>
          <p className="today-measurement-note">
            {current?.measurement_basis ||
              "AQI is a regional model estimate, not a street-level station reading."}
          </p>
        </div>

        <div className="today-hero-visual">
          <img
            className="today-hero-photo"
            src="https://images.unsplash.com/photo-1519501025264-65ba15a82390?auto=format&fit=crop&w=1400&q=85"
            alt=""
            aria-hidden="true"
            fetchPriority="high"
          />
          <div className="today-hero-image-shade" />
          <div className="today-aqi-gauge">
            <svg viewBox="0 0 128 128" role="img" aria-label="Current US Air Quality Index">
              <circle
                className="aqi-gauge-track"
                cx="64"
                cy="64"
                r="53"
              />
              <circle
                className="aqi-gauge-value"
                cx="64"
                cy="64"
                r="53"
                stroke={meta.ring}
                strokeDasharray={`${gaugeProgress} ${circumference}`}
                transform="rotate(-90 64 64)"
              />
            </svg>
            <div className="today-aqi-gauge-label">
              <span>US AQI</span>
              <strong>{aqiAvailable ? Math.round(numericAqi) : "—"}</strong>
              <small>{current?.category || meta.label}</small>
            </div>
          </div>
        </div>
      </motion.section>

      <section className="today-decision-grid" aria-label="Today's activity and exposure">
        <div className="today-panel today-activity-panel">
          <div className="today-panel-heading">
            <div>
              <p className="eyebrow">Make A Plan</p>
              <h2>Is It a Good Time to Go Out?</h2>
            </div>
            <Link to="/recommendations" className="text-link">
              Weekly plan <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
          <Recommendations compact />
          <div className="best-window-card">
            <div className="best-window-icon" aria-hidden="true">
              <Clock3 size={18} />
            </div>
            <div className="best-window-copy">
              <div className="best-window-status-row">
                <span>Recommended forecast window</span>
                <span className="planning-boundary-indicator">
                  {activityThresholdLoading
                    ? "Checking boundary"
                    : activityThresholdError
                      ? "Boundary unavailable"
                      : activityThreshold?.guidance_type === "personalized"
                        ? "Personalized boundary"
                        : "General boundary"}
                </span>
              </div>
              <h3>{formatActivityName(activity)}</h3>
              <strong>
                {activityThresholdLoading
                  ? "Checking forecast window..."
                  : bestWindow
                  ? `${formatTime(bestWindow.start, bestWindow.timeZone)} – ${formatTime(bestWindow.end, bestWindow.timeZone)}`
                  : "No suitable activity window remains today."}
              </strong>
              {bestWindow && (
                <small>{formatDate(bestWindow.start, bestWindow.timeZone)}</small>
              )}
              <small role={activityThresholdError ? "alert" : undefined}>
                {activityThresholdError ||
                  (activityThreshold?.guidance_type === "personalized"
                    ? "Based on your saved profile and AQI-category boundary."
                    : "General AQI-category planning boundary; profile details may be incomplete.")}
              </small>
              <small>
                {bestWindow
                  ? `Highest predicted AQI: ${bestWindow.maximumAQI.toFixed(0)}`
                  : "Peak AQI estimate unavailable."}
              </small>
              <small>Planning aid only—not a medical safety cutoff.</small>
            </div>
          </div>
        </div>

        <div className="today-panel exposure-snapshot">
          <div className="today-panel-heading">
            <div>
              <p className="eyebrow">Exposure Snapshot</p>
              <h2>Your Estimated Outdoor Exposure</h2>
            </div>
          </div>
          <p className="exposure-snapshot-location">
            Selected location: <strong>{selectedLocation.name}</strong>
          </p>
          <div className="exposure-snapshot-freshness">
            <p>
              Provider data updated: {current?.timestamp
                ? formatTimestamp(current.timestamp)
                : "Unavailable"}
            </p>
            <p>
              App last fetched: {currentFetchedAt
                ? formatTimestamp(currentFetchedAt)
                : "Not fetched"}
            </p>
            {current?.data_status === "stale" && (
              <p role="status">Provider data is stale; a newer update is unavailable.</p>
            )}
            {currentDataError && (
              <p role="status">
                {current ? "Refresh failed; showing the last available data." : currentDataError}
              </p>
            )}
          </div>
          <p className="exposure-snapshot-source">
            Source: {current?.data_source || "Unavailable"} ·{" "}
            {current?.measurement_basis || "Regional model estimates, not station readings."}
          </p>
          <div className="exposure-hours-control">
            <label htmlFor="exposure-snapshot-hours">
              Expected outdoor hours
            </label>
            <div className="exposure-hours-input-row">
              <input
                id="exposure-snapshot-hours"
                type="number"
                min="0"
                max="24"
                step="0.5"
                value={exposureHours}
                onChange={(event) => {
                  setExposureHoursDraft(event.target.value);
                  setExposureSaveError("");
                  setExposureSaveMessage("");
                }}
                aria-describedby="exposure-hours-help"
              />
              <span>hours/day</span>
              <button
                className="btn-secondary"
                type="button"
                disabled={savingExposureHours}
                onClick={() => { void saveExposureHours(); }}
              >
                {savingExposureHours ? "Saving…" : "Calculate Exposure"}
              </button>
            </div>
            <small id="exposure-hours-help">
              The estimate updates as you edit. Calculate Exposure also saves the hours to your profile.
            </small>
          </div>
          {exposureSaveError && (
            <p className="error-message" role="alert">{exposureSaveError}</p>
          )}
          {exposureSaveMessage && (
            <p className="exposure-snapshot-saved" role="status">
              {exposureSaveMessage}
            </p>
          )}
          {exposureDuration !== null &&
          (pm25Exposure !== null || pm10Exposure !== null) ? (
            <>
              <p className="exposure-snapshot-duration">
                Concentration × {exposureHoursValue} h outdoors
              </p>
              <div className="exposure-indicator-grid">
                {pm25Exposure !== null && pm25Concentration !== null && (
                  <div>
                    <span>PM2.5 · {pm25Concentration.toFixed(1)} µg/m³</span>
                    <strong>{pm25Exposure.toFixed(1)}</strong>
                    <small>µg·h/m³ · {exposureHoursValue} h</small>
                  </div>
                )}
                {pm10Exposure !== null && pm10Concentration !== null && (
                  <div>
                    <span>PM10 · {pm10Concentration.toFixed(1)} µg/m³</span>
                    <strong>{pm10Exposure.toFixed(1)}</strong>
                    <small>µg·h/m³ · {exposureHoursValue} h</small>
                  </div>
                )}
              </div>
              <details className="exposure-snapshot-note">
                <summary>About this estimate</summary>
                <p>
                  Concentration × time only; not a measured inhaled dose,
                  cumulative personal exposure, or daily health budget.
                </p>
              </details>
            </>
          ) : (
            <p className="exposure-profile-prompt" role="status">
              {exposureDuration === null
                ? "Enter expected outdoor hours from 0 to 24 to calculate an estimate."
                : "Pollutant concentrations are unavailable for this location; no estimate is shown."}
            </p>
          )}
        </div>
      </section>

      <section className="today-section">
        <div className="today-section-heading">
          <div>
            <p className="eyebrow">The Day Ahead</p>
            <h2>Air Quality at a Glance</h2>
          </div>
        </div>
        <div className="preview-grid today-preview-grid">
          <div className="preview-card">
            <div className="preview-card-head">
              <div className="preview-card-title-group">
                <h3>Next 24 Hours</h3>
                {forecastStats && (
                  <span className="inline-stat">
                    Low {forecastStats.low.toFixed(0)} · High {forecastStats.high.toFixed(0)}
                  </span>
                )}
              </div>
              <div className="preview-card-head-actions">
                <Link className="text-link preview-card-link" to="/forecast">
                  Full Forecast <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
            </div>
            <ForecastChart data={forecast} compact />
          </div>

          <div className="preview-card">
            <div className="preview-card-head">
              <h3>Recent AQI Trend</h3>
              <div className="preview-card-head-actions">
                <Link className="text-link preview-card-link" to="/pollution-trends">
                  Explore <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
            </div>
            <p className="meta-row">
              {trends?.summary?.total_readings
                ? `${trends.summary.total_readings.toLocaleString()} historical observations`
                : "Historical readings are not available yet"}
            </p>
            <LineSeriesChart
              data={trends?.daily_trends || []}
              xKey="date"
              formatX={(date) =>
                new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                })
              }
              formatY={(value) => Math.round(value)}
              ariaLabel="Daily average, maximum, and minimum historical AQI trend"
              series={[
                { dataKey: "average_aqi", name: "Average AQI", color: "#16845B" },
                { dataKey: "maximum_aqi", name: "Maximum AQI", color: "#dc2626" },
                { dataKey: "minimum_aqi", name: "Minimum AQI", color: "#62BFC0" },
              ]}
            />
          </div>
        </div>
      </section>

      <section className="today-section">
        <div className="today-section-heading">
          <div>
            <p className="eyebrow">What's In The Air</p>
            <h2>Today's Pollutant Estimates</h2>
            <p className="today-section-description">
              Regional model estimates; severity requires pollutant-specific
              averaging periods.
            </p>
          </div>
          <Link to="/pollution-simulator" className="text-link">
            Explore a scenario <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
        <PollutantCards
          pollutants={current?.pollutants}
          pollutantAssessments={current?.pollutant_assessments}
          relevantPollutants={relevantPollutants}
        />
        <div className="chart-card today-pollutant-chart">
          <div className="today-panel-heading">
            <div>
              <h3>Relative Concentration Readings</h3>
              <p>Bar lengths compare model-estimated concentrations in the same unit.</p>
            </div>
          </div>
          {pollutantChartData.length === 0 ? (
            <p>No pollutant estimates are available.</p>
          ) : (
            <ValueBarChart
              data={pollutantChartData}
              ariaLabel="Relative pollutant concentrations"
              unit="µg/m³"
            />
          )}
        </div>
      </section>

      <section className="today-section today-map-section">
        <div className="today-section-heading">
          <div>
            <p className="eyebrow">Local Context</p>
            <h2>Explore the Air Around You</h2>
            <p className="today-section-description">
              Select a place for its regional AQI and weather estimates.
              Street-level sensors and neighborhood grids are unavailable.
            </p>
          </div>
          <Link to="/hotspots" className="text-link">
            Open full map <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
        <div className="hotspot-map-assistant">
          <AreaMap
            selectedLocation={selectedLocation}
            onLocationContextChange={setMapLocationContext}
          />
          <section className="map-assistant-panel" aria-label="AI chat assistant">
            <h2>AI Assistant</h2>
            <p>Ask about air quality and places shown on the map.</p>
            <AIGuardChat
              locationContext={[
                buildLocationContext(selectedLocation, current),
                mapLocationContext,
              ].filter(Boolean).join("\n\n")}
              locationName={selectedLocation?.name}
              compact
            />
          </section>
        </div>
      </section>
    </div>
  );
}

export default Dashboard;
