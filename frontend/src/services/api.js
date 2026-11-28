
import axios from "axios";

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

export const getCurrentAQI = () => api.get("/current");

export const getForecast = () => api.get("/forecast");

export const getHistory = (startDate, endDate, limit = 100) =>
  api.get("/history", {
    params: {
      start_date: startDate,
      end_date: endDate,
      limit,
    },
  });

export const getPollutionTrends = (startDate, endDate) =>
  api.get("/trends", {
    params: {
      start_date: startDate || undefined,
      end_date: endDate || undefined,
    },
  });

export const getHealth = () => api.get("/health");

export const getAuthSession = () => api.get("/auth/me");

export const getHealthProfile = () =>
  api.get("/preferences/health-profile");

export const saveHealthProfile = (healthProfile) =>
  api.put("/preferences/health-profile", {
    health_profile: healthProfile,
  });

export const getActivityPreferences = () =>
  api.get("/preferences/activity-preferences");

export const saveActivityPreferences = (activityPreferences) =>
  api.put("/preferences/activity-preferences", {
    activity_preferences: activityPreferences,
  });

export const getPollutionAlertPreferences = () =>
  api.get("/preferences/pollution-alerts");

export const savePollutionAlertsEnabled = (enabled) =>
  api.put("/preferences/pollution-alerts/enabled", { enabled });

export const recordPollutionAlertEvent = (alerts) =>
  api.post("/preferences/pollution-alerts/history-events", { alerts });

export const checkPollutionAlertNotification = (alertIds) =>
  api.post("/preferences/pollution-alerts/notification-check", {
    alert_ids: alertIds,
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

export const logout = () => api.post("/auth/logout");

// =====================================
// RECOMMENDATIONS & EXPOSURE APIs
// =====================================

export const getRecommendations = (activity = "walking") =>
  api.get("/recommendations", {
    params: { activity },
  });

export const getHealthAwareRecommendations = (activity, profile) =>
  api.post("/recommendations", {
    activity,
    age_group: profile.age_group,
    respiratory_sensitivity: profile.respiratory_sensitivity,
    activity_level: profile.activity_level,
  });

export const calculateExposure = (durationMinutes) =>
  api.post("/exposure", {
    duration_minutes: durationMinutes,
  });

// =====================================
// RAG CHATBOT API
// =====================================

export const askAIGuard = (question, locationContext = "") =>
  api.post("/ask", {
    question,
    location_context: locationContext,
  });

// =====================================
// MULTI-LOCATION AQI APIs
// =====================================

export const searchCities = (name) =>
  api.get("/search-city", {
    params: { name },
  });

export const getCurrentAQIForLocation = (location) =>
  api.get("/current", {
    params: {
      city: location.name,
      latitude: location.latitude,
      longitude: location.longitude,
      timezone: location.timezone,
    },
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

// =====================================
// PERSONALIZED HEALTH RISK API
// =====================================

export const calculateHealthRisk = (profile) =>
  api.post("/health-risk", profile);

export default api;
