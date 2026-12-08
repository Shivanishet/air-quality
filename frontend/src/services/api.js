
import axios from "axios";
import { isValidLocation } from "../utils/location";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "/api",
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

// =====================================
// DASHBOARD APIs
// =====================================

function getLocationParams(location) {
  if (!location) return {};
  if (!isValidLocation(location)) {
    throw new TypeError("A valid selected location is required.");
  }
  return {
    latitude: Number(location.latitude),
    longitude: Number(location.longitude),
    timezone: location.timezone || "auto",
    city: location.name,
    admin1: location.admin1 || "",
    country: location.country || "",
  };
}

export const getCurrentAQI = (location) =>
  api.get("/current", { params: getLocationParams(location) });

export const getForecast = (location) =>
  api.get("/forecast", { params: getLocationParams(location) });

export const getPollutionTrends = (startDate, endDate, location) =>
  api.get("/trends", {
    params: {
      start_date: startDate || undefined,
      end_date: endDate || undefined,
      ...getLocationParams(location),
    },
  });

export const getHealth = () => api.get("/health");

export const getAuthSession = () => api.get("/auth/me");

export const getHealthProfile = () =>
  api.get("/preferences/health-profile");

export const saveHealthProfile = (healthProfile, clearFields = []) =>
  api.put("/preferences/health-profile", {
    health_profile: healthProfile,
    ...(clearFields.length ? { clear_fields: clearFields } : {}),
  });

export const completeHealthProfileOnboarding = (healthProfile) =>
  api.put("/preferences/health-profile/onboarding", {
    health_profile: healthProfile,
  });

export const getProfileCompletion = () =>
  api.get("/preferences/profile-completion");

export const dismissProfileCompletion = () =>
  api.put("/preferences/profile-completion", { dismissed: true });

export const getHouseholdExposure = () =>
  api.get("/preferences/household-exposure");

export const getHouseholdPersonalizedGuidance = (householdProfile) =>
  api.post("/personalization/household-guidance", {
    household_profile: householdProfile,
  });

export const saveHouseholdExposure = (householdProfile) =>
  api.put("/preferences/household-exposure", {
    household_profile: householdProfile,
  });

export const deleteHouseholdExposure = () =>
  api.delete("/preferences/household-exposure");

export const getHouseholdActivities = () =>
  api.get("/preferences/household-activities");

export const createHouseholdActivity = (activity) =>
  api.post("/preferences/household-activities", { activity });

export const updateHouseholdActivity = (activityId, activity) =>
  api.put(`/preferences/household-activities/${activityId}`, { activity });

export const deleteHouseholdActivity = (activityId) =>
  api.delete(`/preferences/household-activities/${activityId}`);

export const getHouseholdInsights = (location) =>
  api.get("/personalization/household-insights", {
    params: getLocationParams(location),
  });

export const getActivityPreferences = () =>
  api.get("/preferences/activity-preferences");

export const saveActivityPreferences = (activityPreferences) =>
  api.put("/preferences/activity-preferences", {
    activity_preferences: activityPreferences,
  });

export const createActivityScheduleEntry = (activity) =>
  api.post("/preferences/activity-preferences/schedule", { activity });

export const updateActivityScheduleEntry = (entryId, activity) =>
  api.put(`/preferences/activity-preferences/schedule/${entryId}`, { activity });

export const deleteActivityScheduleEntry = (entryId) =>
  api.delete(`/preferences/activity-preferences/schedule/${entryId}`);

export const getPollutionAlertPreferences = () =>
  api.get("/preferences/pollution-alerts");

export const savePollutionAlertsEnabled = (enabled) =>
  api.put("/preferences/pollution-alerts/enabled", { enabled });

export const savePollutionBrowserAlertsEnabled = (enabled) =>
  api.put("/preferences/pollution-alerts/browser-enabled", { enabled });

export const savePollutionEmailAlertSettings = (settings) =>
  api.put("/preferences/pollution-alerts/email-settings", settings);

export const saveAqiReportEmailSettings = (enabled) =>
  api.put("/preferences/pollution-alerts/aqi-report-email-settings", { enabled });

export const savePollutionNotificationSettings = (settings) =>
  api.put("/preferences/pollution-alerts/notification-settings", settings);

export const getPollutionAlertNotifications = () =>
  api.get("/preferences/pollution-alerts/notifications");

export const markPollutionNotificationRead = (notificationId) =>
  api.put(
    `/preferences/pollution-alerts/notifications/${notificationId}/read`
  );

export const markAllPollutionNotificationsRead = () =>
  api.put("/preferences/pollution-alerts/notifications/read-all");

export const deletePollutionNotification = (notificationId) =>
  api.delete(
    `/preferences/pollution-alerts/notifications/${notificationId}`
  );

export const sendPollutionAlertTestEmail = () =>
  api.post("/preferences/pollution-alerts/test-email");

export const recordPollutionAlertEvent = (alerts) =>
  api.post("/preferences/pollution-alerts/history-events", { alerts });

export const checkPollutionAlertNotification = (alertIds, location, channel = "in_app") =>
  api.post("/preferences/pollution-alerts/notification-check", {
    alert_ids: alertIds,
    channel,
    ...(location ? {
      location: {
        name: location.name,
        admin1: location.admin1 || "",
        country: location.country || "",
        latitude: Number(location.latitude),
        longitude: Number(location.longitude),
      },
    } : {}),
  });

export const deletePollutionAlertHistoryEntry = (entryId) =>
  api.delete(`/preferences/pollution-alerts/history/${entryId}`);

export const clearPollutionAlertHistory = () =>
  api.delete("/preferences/pollution-alerts/history");

export const migrateLegacyPreferences = (preferences) =>
  api.post("/preferences/legacy-migration", preferences);

export const getLegacyMigrationState = (accountId) =>
  api.get("/preferences/legacy-migration-state", {
    params: { expected_account_id: accountId },
  });

export const signup = (name, email, password) =>
  api.post("/auth/signup", { name, email, password });

export const login = (email, password) =>
  api.post("/auth/login", { email, password });

export const verifyEmail = (token) =>
  api.post("/auth/verify-email", { token });

export const resendVerificationEmail = () =>
  api.post("/auth/verification/resend");

export const requestPasswordReset = (email) =>
  api.post("/auth/password-reset/request", { email });

export const validatePasswordReset = (token) =>
  api.post("/auth/password-reset/validate", { token });

export const confirmPasswordReset = (token, newPassword) =>
  api.post("/auth/password-reset/confirm", {
    token,
    new_password: newPassword,
  });

export const changeAccountEmail = (email, password) =>
  api.put("/auth/email", { email, password });

export const logout = () => api.post("/auth/logout");

// =====================================
// RECOMMENDATIONS & EXPOSURE APIs
// =====================================

export const getRecommendations = (activity = "walking", location) =>
  api.get("/recommendations", {
    params: { activity, ...getLocationParams(location) },
  });

export const getHealthAwareRecommendations = (
  activity,
  durationMinutes = 30,
  location,
  customActivityName,
  plannedDate,
  planningBoundary,
  customActivityIntensity,
  customActivitySetting
) =>
  api.post("/recommendations", {
    activity,
    duration_minutes: durationMinutes,
    ...(plannedDate ? { planned_date: plannedDate } : {}),
    ...(Number.isFinite(Number(planningBoundary))
      ? { planning_boundary: Number(planningBoundary) }
      : {}),
    ...(activity === "custom"
      ? {
          custom_activity_name: customActivityName,
          ...(customActivityIntensity
            ? { custom_activity_intensity: customActivityIntensity }
            : {}),
          ...(customActivitySetting
            ? { custom_activity_setting: customActivitySetting }
            : {}),
        }
      : {}),
    ...getLocationParams(location),
  });

export const getPersonalizedActivityThreshold = (
  activity,
  durationMinutes,
  customActivityIntensity,
  customActivitySetting
) =>
  api.post("/personalization/activity-threshold", {
    activity,
    duration_minutes: durationMinutes,
    ...(activity === "custom"
      ? {
          ...(customActivityIntensity
            ? { custom_activity_intensity: customActivityIntensity }
            : {}),
          ...(customActivitySetting
            ? { custom_activity_setting: customActivitySetting }
            : {}),
        }
      : {}),
  });

export const getPersonalizedAlerts = (aqi, pollutants) =>
  api.post("/personalization/alerts", { aqi, pollutants });

export const getRelevantPollutants = () =>
  api.get("/personalization/relevant-pollutants");

// =====================================
// RAG CHATBOT API
// =====================================

export const getAssistantConversation = () =>
  api.get("/assistant/conversation");

export const clearAssistantConversation = () =>
  api.delete("/assistant/conversation");

export const askAIGuard = (question, locationContext = "", requestId) =>
  api.post("/ask", {
    question,
    location_context: locationContext,
    request_id: requestId,
  });

// =====================================
// MULTI-LOCATION AQI APIs
// =====================================

export const searchCities = (name, location) =>
  api.get("/search-city", {
    params: {
      name,
      ...(isValidLocation(location)
        ? {
            latitude: Number(location.latitude),
            longitude: Number(location.longitude),
          }
        : {}),
    },
  });

export const getCurrentAQIForLocation = (location) =>
  api.get("/current", {
    params: getLocationParams(location),
  });

export const reverseGeocodeLocation = (latitude, longitude) =>
  api.get("/reverse-geocode", {
    params: { latitude, longitude },
  });

export const getLocationConditions = (latitude, longitude) =>
  api.get("/location-conditions", {
    params: { latitude, longitude },
  });

export const getDrivingRoute = (origin, destination) =>
  api.get("/route", {
    params: {
      origin_latitude: origin.latitude,
      origin_longitude: origin.longitude,
      destination_latitude: destination.latitude,
      destination_longitude: destination.longitude,
    },
  });

export const getSmartCommuteRecommendation = (origin, destination) =>
  api.post("/commute/recommendation", { origin, destination });

// =====================================
// PERSONALIZED HEALTH RISK API
// =====================================

export const getAirQualityLocation = () =>
  api.get("/preferences/air-quality-location");

export const saveAirQualityLocation = (location) =>
  api.put("/preferences/air-quality-location", { location });

export const resetAirQualityLocation = () =>
  api.delete("/preferences/air-quality-location");

export const calculateHealthRisk = (location) =>
  api.post("/health-risk", getLocationParams(location));

export default api;
