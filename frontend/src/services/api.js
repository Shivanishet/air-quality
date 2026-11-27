
import axios from "axios";

const api = axios.create({
  baseURL: "/api",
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

export const getAuthSession = () => api.get("/auth/session");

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
