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
  findRecommendedActivitySlots,
  getForecastDateKey,
} from "../utils/activityPlanner";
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
  const [error, setError] = useState("");
  const [currentGuidanceState, setCurrentGuidanceState] = useState({
    current: null,
    data: null,
    error: "",
  });
  const [planningSelection, setPlanningSelection] = useState(null);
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
  const savedActivity =
    savedSchedule?.activity || activityPreferences?.activity || "walking";
  const savedDurationMinutes =
    Number(savedSchedule?.duration_minutes) ||
    Number(activityPreferences?.duration) * 60 ||
    30;
  const activity = planningSelection?.activity ?? savedActivity;
  const durationMinutes =
    planningSelection?.durationMinutes ?? savedDurationMinutes;
  const plannedDate =
    planningSelection?.plannedDate ??
    savedSchedule?.scheduled_date ??
    new Date().toLocaleDateString("en-CA");
  const customActivityName =
    planningSelection?.customActivityName ??
    savedSchedule?.custom_activity_name ??
    "";
  const customActivityIntensity =
    planningSelection?.customActivityIntensity ?? "";
  const customActivitySetting =
    planningSelection?.customActivitySetting ?? "";
  const activityBoundaryRequestKey = [
    activity,
    durationMinutes,
    customActivityIntensity,
    customActivitySetting,
  ].join(":");
  const activityBoundaryMatches =
    activityBoundaryState.profile === healthProfile &&
    activityBoundaryState.requestKey === activityBoundaryRequestKey;
  const activityThreshold = activityBoundaryMatches
    ? activityBoundaryState.data
    : null;

  const activityThresholdError =
    activity === "indoor" ||
    (activity === "custom" && customActivitySetting === "indoor")
      ? "Outdoor AQI cannot assess indoor air quality; no AQI-based window is shown."
      : activity === "custom" &&
          (!customActivitySetting || !customActivityIntensity)
        ? "Choose the custom activity's setting and intensity to assess outdoor AQI."
        : !Number.isFinite(durationMinutes) || durationMinutes <= 0
          ? "Enter a valid duration to check the planning boundary."
          : activityBoundaryMatches
            ? activityBoundaryState.error
            : "";
  const activityThresholdLoading =
    !healthProfileLoading &&
    !activityPreferencesLoading &&
    !activityThresholdError &&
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
    if (
      activity === "indoor" ||
      (activity === "custom" &&
        (customActivitySetting !== "outdoor" || !customActivityIntensity)) ||
      !Number.isFinite(durationMinutes) ||
      durationMinutes <= 0
    ) return () => { active = false; };

    getPersonalizedActivityThreshold(
      activity,
      Math.ceil(durationMinutes),
      customActivityIntensity,
      customActivitySetting
    )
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
    customActivityIntensity,
    customActivitySetting,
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

  const bestWindowResult = useMemo(() => {
    if (
      !forecast.length ||
      planningSelection?.inputError ||
      !Number.isFinite(activityThreshold?.recommended_aqi_threshold)
    ) return { slot: null, reason: "threshold_unavailable", candidateCount: 0 };
    try {
      const dateForecast = forecast.filter(
        (item) =>
          getForecastDateKey(item.forecast_time, forecastTimeZone) === plannedDate
      );
      const result = findRecommendedActivitySlots(dateForecast, {
        durationMinutes,
        threshold: activityThreshold.recommended_aqi_threshold,
        limit: 24,
        now: currentTime,
        restrictToDate: true,
        timeZone: forecastTimeZone,
        allowCurrentTimeStart: false,
      });
      return {
        slot: result.slots[0] || null,
        reason: result.reason,
        candidateCount: result.slots.length,
      };
    } catch (planningError) {
      console.error("Could not calculate a suitable activity window:", planningError);
      return { slot: null, reason: "calculation_error", candidateCount: 0 };
    }
  }, [
    activityThreshold,
    currentTime,
    durationMinutes,
    forecast,
    forecastTimeZone,
    plannedDate,
    planningSelection?.inputError,
  ]);
  const bestWindow = bestWindowResult.slot;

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
                : selectedLocationSource === "fallback"
                  ? "Default Location"
                  : "Saved Location"}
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

      <section
        className="today-decision-grid"
        aria-label="Today's activity recommendations"
        style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
      >
        <div
          className="today-panel today-activity-panel"
          style={{
            width: "100%",
            maxWidth: "960px",
            justifySelf: "center",
          }}
        >
          <div className="today-panel-heading">
            <div>
              <p className="eyebrow">Make A Plan</p>
              <h2>Is It a Good Time to Go Out?</h2>
            </div>
            <Link to="/recommendations" className="text-link">
              Weekly plan <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
          <Recommendations
            compact
            onSelectionChange={setPlanningSelection}
          />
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
              <h3>
                {activity === "custom"
                  ? customActivityName || "Custom activity"
                  : formatActivityName(activity)}
              </h3>
              <strong>
                {activityThresholdLoading
                  ? "Checking forecast window..."
                  : bestWindow
                  ? `${formatTime(bestWindow.start, bestWindow.timeZone)} – ${formatTime(bestWindow.end, bestWindow.timeZone)}`
                  : activityThresholdError ||
                    (bestWindowResult.reason === "threshold"
                      ? "No full-duration window meets the applicable AQI-category planning reference."
                      : bestWindowResult.reason === "no_forecast"
                        ? "Hourly forecast coverage is unavailable for the selected date."
                        : "No suitable forecast window is available for the selected date.")}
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
                  ? `Predicted AQI: average ${bestWindow.averageAQI.toFixed(1)} · peak ${bestWindow.maximumAQI.toFixed(1)}`
                  : "Peak AQI estimate unavailable."}
              </small>
              {bestWindow && (
                <small>
                  {bestWindowResult.candidateCount > 1
                    ? `Lowest average AQI among ${bestWindowResult.candidateCount} suitable forecast windows.`
                    : "Best available full-duration window within the planning reference."}
                </small>
              )}
              <small>
                Window checks use hourly AQI forecasts; future pollutant concentrations are unavailable.
              </small>
              <small>Planning aid only—not a medical safety cutoff.</small>
            </div>
          </div>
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
              <p>
                Bars compare concentrations in the same unit; they do not directly indicate health risk.
              </p>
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
