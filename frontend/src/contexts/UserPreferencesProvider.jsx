import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  checkPollutionAlertNotification as checkPollutionAlertNotificationRequest,
  clearPollutionAlertHistory as clearPollutionAlertHistoryRequest,
  completeHealthProfileOnboarding as completeHealthProfileOnboardingRequest,
  createActivityScheduleEntry as createActivityScheduleEntryRequest,
  deleteActivityScheduleEntry as deleteActivityScheduleEntryRequest,
  dismissProfileCompletion as dismissProfileCompletionRequest,
  deleteHouseholdExposure as deleteHouseholdExposureRequest,
  getActivityPreferences,
  getAirQualityLocation,
  getHouseholdExposure,
  getHealthProfile,
  getProfileCompletion,
  getPollutionAlertPreferences,
  getPollutionAlertNotifications,
  markPollutionNotificationRead as markPollutionNotificationReadRequest,
  markAllPollutionNotificationsRead as markAllPollutionNotificationsReadRequest,
  deletePollutionNotification as deletePollutionNotificationRequest,
  sendPollutionAlertTestEmail as sendPollutionAlertTestEmailRequest,
  deletePollutionAlertHistoryEntry as deletePollutionAlertHistoryEntryRequest,
  recordPollutionAlertEvent as recordPollutionAlertEventRequest,
  saveActivityPreferences as saveActivityPreferencesRequest,
  updateActivityScheduleEntry as updateActivityScheduleEntryRequest,
  saveAirQualityLocation as saveAirQualityLocationRequest,
  resetAirQualityLocation as resetAirQualityLocationRequest,
  saveHealthProfile as saveHealthProfileRequest,
  saveHouseholdExposure as saveHouseholdExposureRequest,
  savePollutionAlertsEnabled as savePollutionAlertsEnabledRequest,
  savePollutionBrowserAlertsEnabled as savePollutionBrowserAlertsEnabledRequest,
  savePollutionEmailAlertSettings as savePollutionEmailAlertSettingsRequest,
  saveAqiReportEmailSettings as saveAqiReportEmailSettingsRequest,
  savePollutionNotificationSettings as savePollutionNotificationSettingsRequest,
} from "../services/api";
import { useAuth } from "./useAuth";
import { UserPreferencesContext } from "./user-preferences-context";
import {
  normalizeSelectedLocation,
  parseStoredSelectedLocation,
  resolveAirQualityLocation,
  selectedLocationStorageKey,
  getCurrentBrowserPosition,
} from "../utils/location";

function readStoredLocation(storageKey) {
  if (typeof window === "undefined") return null;
  try {
    const stored = window.localStorage.getItem(storageKey);
    if (stored === null) return null;
    const location = parseStoredSelectedLocation(stored);
    if (!location) {
      console.error("Saved air-quality location is invalid and was ignored.");
    }
    return location;
  } catch (error) {
    console.error("Could not read the saved air-quality location:", error);
    return null;
  }
}

export function UserPreferencesProvider({ children }) {
  const { user } = useAuth();
  const accountId = user?.id || "anonymous";
  const storageKey = selectedLocationStorageKey(accountId);

  const [state, setState] = useState({
    user: null,
    healthProfile: null,
    healthProfileLoading: false,
    healthProfileError: "",
    airQualityLocation: null,
    airQualityLocationLoading: false,
    airQualityLocationError: "",
    profilePromptDismissed: false,
    profileCompletion: null,
    profileCompletionLoading: false,
    profileCompletionError: "",
    householdProfile: null,
    householdUpdatedAt: null,
    householdPersonalizedGuidance: null,
    householdLoading: false,
    householdError: "",
    activityPreferences: null,
    activityPreferencesLoading: false,
    activityPreferencesError: "",
    alertsEnabled: true,
    alertsEnabledConfigured: false,
    browserAlertsEnabled: false,
    browserAlertsEnabledConfigured: false,
    alertHistory: [],
    emailAlertsEnabled: false,
    emailAlertsEnabledConfigured: false,
    emailAlertPreferences: null,
    emailAlertPreferencesConfigured: false,
    emailAlertLocation: null,
    monitoringLocation: null,
    registeredEmail: null,
    emailVerified: false,
    emailAlertStatus: "disabled",
    aqiReportEmailsEnabled: false,
    aqiReportEmailsEnabledConfigured: false,
    aqiReportEmailStatus: null,
    emailDeliveryStatus: null,
    emailDeliveryConfigured: false,
    workerStatus: { status: "unavailable" },
    notifications: [],
    unreadNotificationCount: 0,
    notificationsRefreshing: false,
    notificationsError: "",
    alertsLoading: false,
    alertsError: "",
  });
  const [storedLocationState, setStoredLocationState] = useState(() => ({
    storageKey,
    location: readStoredLocation(storageKey),
  }));
  const [currentLocationState, setCurrentLocationState] = useState({
    storageKey,
    active: false,
  });
  const [locationPersistenceError, setLocationPersistenceError] = useState({
    storageKey,
    error: "",
  });
  const locationUpdateId = useRef(0);
  const activityPreferencesRequestId = useRef(0);
  const notificationsRefreshInFlight = useRef(false);
  const locationRestoreInFlight = useRef("");

  useEffect(() => {
    locationUpdateId.current += 1;
    setCurrentLocationState({ storageKey, active: false });
  }, [storageKey]);

  const storedLocation = useMemo(
    () => storedLocationState.storageKey === storageKey
      ? storedLocationState.location
      : readStoredLocation(storageKey),
    [storageKey, storedLocationState]
  );
  const selectedLocationPersistenceError =
    locationPersistenceError.storageKey === storageKey
      ? locationPersistenceError.error
      : "";

  const persistSelectedLocation = useCallback(
    (location, selectionType) => {
      const normalized = normalizeSelectedLocation(location, selectionType);
      setStoredLocationState({ storageKey, location: normalized });
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(normalized));
        setLocationPersistenceError({ storageKey, error: "" });
      } catch (error) {
        console.error("Could not persist the selected air-quality location:", error);
        setLocationPersistenceError({
          storageKey,
          error: "The selected location is active for this session, but could not be saved in this browser.",
        });
      }
      return normalized;
    },
    [storageKey]
  );

  const updateSelectedLocation = useCallback(
    (location, selectionType) => {
      locationUpdateId.current += 1;
      const saved = persistSelectedLocation(location, selectionType);
      setCurrentLocationState({
        storageKey,
        active: selectionType === "gps",
      });
      if (selectionType === "gps" && user) {
        void saveAirQualityLocationRequest(saved).catch((error) => {
          console.error("Could not persist the current location mode:", error);
          setLocationPersistenceError({
            storageKey,
            error: "Current location is active for this session, but could not be saved.",
          });
        });
      }
      return saved;
    },
    [persistSelectedLocation, storageKey, user]
  );

  const deactivateCurrentLocation = useCallback(() => {
    setCurrentLocationState({ storageKey, active: false });
  }, [storageKey]);

  useEffect(() => {
    let active = true;

    if (!user) return undefined;

    Promise.allSettled([
      getHealthProfile(),
      getAirQualityLocation(),
      getActivityPreferences(),
      getPollutionAlertPreferences(),
      getProfileCompletion(),
      getHouseholdExposure(),
    ]).then((
      [
        healthResult,
        locationResult,
        activityResult,
        alertsResult,
        completionResult,
        householdResult,
      ]
    ) => {
      if (!active) return;

      if (healthResult.status === "rejected") {
        console.error(
          "Could not load your health profile:",
          healthResult.reason
        );
      }
      if (locationResult.status === "rejected") {
        console.error(
          "Could not load your saved air-quality location:",
          locationResult.reason
        );
      }
      if (activityResult.status === "rejected") {
        console.error(
          "Could not load your activity preferences:",
          activityResult.reason
        );
      }
      if (alertsResult.status === "rejected") {
        console.error(
          "Could not load your pollution alert preferences:",
          alertsResult.reason
        );
      }
      if (completionResult.status === "rejected") {
        console.error(
          "Could not load your profile completion preference:",
          completionResult.reason
        );
      }
      if (householdResult.status === "rejected") {
        console.error(
          "Could not load household exposure details:",
          householdResult.reason
        );
      }

      setState({
        user,
        healthProfile:
          healthResult.status === "fulfilled"
            ? healthResult.value.data.health_profile
            : null,
        healthProfileLoading: false,
        healthProfileError:
          healthResult.status === "rejected"
            ? "Could not load your saved health profile."
            : "",
        airQualityLocation:
          locationResult.status === "fulfilled"
            ? locationResult.value.data.air_quality_location
            : null,
        airQualityLocationLoading: false,
        airQualityLocationError:
          locationResult.status === "rejected"
            ? "Could not load your saved air-quality location."
            : "",
        profilePromptDismissed:
          completionResult.status === "fulfilled"
            ? completionResult.value.data.dismissed
            : false,
        profileCompletion:
          completionResult.status === "fulfilled"
            ? completionResult.value.data.profile_completion
            : null,
        profileCompletionLoading: false,
        profileCompletionError:
          completionResult.status === "rejected"
            ? "Could not load your profile prompt preference."
            : "",
        householdProfile:
          householdResult.status === "fulfilled"
            ? householdResult.value.data.household_profile
            : null,
        householdUpdatedAt:
          householdResult.status === "fulfilled"
            ? householdResult.value.data.updated_at
            : null,
        householdPersonalizedGuidance:
          householdResult.status === "fulfilled"
            ? householdResult.value.data.personalized_guidance
            : null,
        householdLoading: false,
        householdError:
          householdResult.status === "rejected"
            ? "Could not load your saved household details."
            : "",
        activityPreferences:
          activityResult.status === "fulfilled"
            ? activityResult.value.data.activity_preferences
            : null,
        activityPreferencesLoading: false,
        activityPreferencesError:
          activityResult.status === "rejected"
            ? "Could not load your saved activity preferences."
            : "",
        alertsEnabled:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.alerts_enabled
            : true,
        alertsEnabledConfigured:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.alerts_enabled_configured === true
            : false,
        browserAlertsEnabled:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.browser_alerts_enabled
            : false,
        browserAlertsEnabledConfigured:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.browser_alerts_enabled_configured === true
            : false,
        alertHistory:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.alert_history
            : [],
        emailAlertsEnabled:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.email_alerts_enabled
            : false,
        emailAlertsEnabledConfigured:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.email_alerts_enabled_configured === true
            : false,
        emailAlertPreferences:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.email_alert_preferences
            : null,
        emailAlertPreferencesConfigured:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.email_alert_preferences_configured === true
            : false,
        emailAlertLocation:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.email_alert_location
            : null,
        monitoringLocation:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.monitoring_location
            : null,
        registeredEmail:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.registered_email
            : null,
        emailVerified:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.email_verified
            : false,
        emailAlertStatus:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.email_alert_status
            : "disabled",
        aqiReportEmailsEnabled:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.aqi_report_emails_enabled
            : false,
        aqiReportEmailsEnabledConfigured:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.aqi_report_emails_enabled_configured === true
            : false,
        aqiReportEmailStatus:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.aqi_report_email_status
            : null,
        emailDeliveryStatus:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.email_delivery_status
            : null,
        emailDeliveryConfigured:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.email_delivery_configured === true
            : false,
        workerStatus:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.worker_status || { status: "unavailable" }
            : { status: "unavailable" },
        notifications:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.notifications || []
            : [],
        unreadNotificationCount:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.unread_count || 0
            : 0,
        notificationsError:
          alertsResult.status === "rejected"
            ? "Could not load notification history."
            : "",
        alertsLoading: false,
        alertsError:
          alertsResult.status === "rejected"
            ? "Could not load your saved pollution alert preferences."
            : "",
      });
    });

    return () => {
      active = false;
    };
  }, [user]);

  const refreshPollutionNotifications = useCallback(async () => {
    if (!user) return;
    if (notificationsRefreshInFlight.current) return;
    notificationsRefreshInFlight.current = true;
    setState((previous) => previous.user === user
      ? {
          ...previous,
          notificationsRefreshing: true,
          notificationsError: "",
        }
      : previous);
    try {
      const response = await getPollutionAlertNotifications();
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          notifications: Array.isArray(response.data.notifications)
            ? response.data.notifications
            : [],
          unreadNotificationCount: Number.isInteger(response.data.unread_count)
            ? response.data.unread_count
            : 0,
          workerStatus: response.data.worker_status || { status: "unavailable" },
          emailDeliveryStatus: response.data.email_delivery_status || null,
          emailDeliveryConfigured:
            response.data.email_delivery_configured === true,
          notificationsError: "",
        };
      });
    } catch (error) {
      console.error("Could not refresh pollution notifications:", error);
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          notificationsError:
            error.response?.data?.error ||
            "Could not refresh notification history.",
        };
      });
      throw error;
    } finally {
      notificationsRefreshInFlight.current = false;
      setState((previous) => previous.user === user
        ? { ...previous, notificationsRefreshing: false }
        : previous);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return undefined;
    const timer = window.setInterval(() => {
      refreshPollutionNotifications().catch(() => {});
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [refreshPollutionNotifications, user]);

  const saveHealthProfile = useCallback(
    async (healthProfile, clearFields = []) => {
      if (!user) {
        throw new Error("Sign in to save your health profile.");
      }

      const response = await saveHealthProfileRequest(healthProfile, clearFields);
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          healthProfile: response.data.health_profile,
          profileCompletion: response.data.profile_completion,
          healthProfileLoading: false,
          healthProfileError: "",
        };
      });
      return response.data.health_profile;
    },
    [user]
  );

  const saveAirQualityLocation = useCallback(
    async (location) => {
      if (!user) {
        throw new Error("Sign in to save your air-quality location.");
      }
      const updateId = ++locationUpdateId.current;
      const response = await saveAirQualityLocationRequest(location);
      const savedLocation = response.data.air_quality_location;
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          airQualityLocation: savedLocation,
          airQualityLocationLoading: false,
          airQualityLocationError: "",
        };
      });
      if (updateId === locationUpdateId.current) {
        const selectionType =
          location.selectionType ||
          (location.source === "device" ? "gps" : "manual");
        persistSelectedLocation(
          { ...savedLocation, ...location },
          selectionType
        );
        deactivateCurrentLocation();
      }
      return savedLocation;
    },
    [deactivateCurrentLocation, persistSelectedLocation, user]
  );

  const resetAirQualityLocation = useCallback(async () => {
    if (!user) {
      throw new Error("Sign in to reset your air-quality location.");
    }
    const updateId = ++locationUpdateId.current;
    await resetAirQualityLocationRequest();
    if (updateId === locationUpdateId.current) {
      setStoredLocationState({ storageKey, location: null });
      deactivateCurrentLocation();
      setLocationPersistenceError({ storageKey, error: "" });
      try {
        window.localStorage.removeItem(storageKey);
      } catch (error) {
        console.error("Could not clear the saved air-quality location:", error);
        setLocationPersistenceError({
          storageKey,
          error: "The profile location was restored, but the previous browser location could not be cleared.",
        });
      }
    }
    setState((previous) => {
      if (previous.user !== user) return previous;
      return {
        ...previous,
        airQualityLocation: null,
        airQualityLocationLoading: false,
        airQualityLocationError: "",
      };
    });
  }, [deactivateCurrentLocation, storageKey, user]);

  const completeProfileOnboarding = useCallback(
    async (healthProfile) => {
      if (!user) {
        throw new Error("Sign in to complete your profile.");
      }

      const response = await completeHealthProfileOnboardingRequest(
        healthProfile
      );
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          healthProfile: response.data.health_profile,
          profileCompletion: response.data.profile_completion,
          healthProfileLoading: false,
          healthProfileError: "",
        };
      });
      return response.data.health_profile;
    },
    [user]
  );

  const dismissProfileCompletion = useCallback(async () => {
    if (!user) {
      throw new Error("Sign in to save your profile preference.");
    }

    try {
      const response = await dismissProfileCompletionRequest();
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          profilePromptDismissed: response.data.dismissed,
          profileCompletion:
            response.data.profile_completion || previous.profileCompletion,
          profileCompletionError: "",
        };
      });
    } catch (error) {
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          profileCompletionError:
            error.response?.data?.error ||
            "Could not save your profile prompt preference.",
        };
      });
      throw error;
    }
  }, [user]);

  const saveHouseholdProfile = useCallback(
    async (householdProfile) => {
      if (!user) {
        throw new Error("Sign in to save household exposure details.");
      }
      const response = await saveHouseholdExposureRequest(householdProfile);
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          householdProfile: response.data.household_profile,
          householdUpdatedAt: response.data.updated_at,
          householdPersonalizedGuidance:
            response.data.personalized_guidance,
          householdLoading: false,
          householdError: "",
        };
      });
      return response.data.household_profile;
    },
    [user]
  );

  const deleteHouseholdProfile = useCallback(async () => {
    if (!user) {
      throw new Error("Sign in to delete household exposure details.");
    }
    await deleteHouseholdExposureRequest();
    setState((previous) => {
      if (previous.user !== user) return previous;
      return {
        ...previous,
        householdProfile: null,
        householdUpdatedAt: null,
        householdPersonalizedGuidance: null,
        householdLoading: false,
        householdError: "",
      };
    });
  }, [user]);

  const saveActivityPreferences = useCallback(
    async (activityPreferences) => {
      if (!user) {
        throw new Error("Sign in to save your activity preferences.");
      }

      const requestId = ++activityPreferencesRequestId.current;
      const response = await saveActivityPreferencesRequest(
        activityPreferences
      );
      if (requestId !== activityPreferencesRequestId.current) {
        return response.data.activity_preferences;
      }
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          activityPreferences: response.data.activity_preferences,
          activityPreferencesLoading: false,
          activityPreferencesError: "",
        };
      });
      return response.data.activity_preferences;
    },
    [user]
  );

  const applyActivityPreferencesResponse = useCallback(
    (response, requestId) => {
      const activityPreferences = response.data.activity_preferences;
      if (requestId !== activityPreferencesRequestId.current) {
        return activityPreferences;
      }
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          activityPreferences,
          activityPreferencesLoading: false,
          activityPreferencesError: "",
        };
      });
      return activityPreferences;
    },
    [user]
  );

  const createActivityScheduleEntry = useCallback(
    async (activity) => {
      if (!user) throw new Error("Sign in to save your activity schedule.");
      const requestId = ++activityPreferencesRequestId.current;
      return applyActivityPreferencesResponse(
        await createActivityScheduleEntryRequest(activity),
        requestId
      );
    },
    [applyActivityPreferencesResponse, user]
  );

  const updateActivityScheduleEntry = useCallback(
    async (entryId, activity) => {
      if (!user) throw new Error("Sign in to save your activity schedule.");
      const requestId = ++activityPreferencesRequestId.current;
      return applyActivityPreferencesResponse(
        await updateActivityScheduleEntryRequest(entryId, activity),
        requestId
      );
    },
    [applyActivityPreferencesResponse, user]
  );

  const deleteActivityScheduleEntry = useCallback(
    async (entryId) => {
      if (!user) throw new Error("Sign in to update your activity schedule.");
      const requestId = ++activityPreferencesRequestId.current;
      return applyActivityPreferencesResponse(
        await deleteActivityScheduleEntryRequest(entryId),
        requestId
      );
    },
    [applyActivityPreferencesResponse, user]
  );

  const refreshActivityPreferences = useCallback(async () => {
    if (!user) {
      throw new Error("Sign in to refresh your activity preferences.");
    }

    const requestId = ++activityPreferencesRequestId.current;
    const response = await getActivityPreferences();
    const activityPreferences = response.data.activity_preferences;
    if (requestId !== activityPreferencesRequestId.current) {
      return activityPreferences;
    }
    setState((previous) => {
      if (previous.user !== user) return previous;
      return {
        ...previous,
        activityPreferences,
        activityPreferencesLoading: false,
        activityPreferencesError: "",
      };
    });
    return activityPreferences;
  }, [user]);

  const savePollutionAlertsEnabled = useCallback(
    async (enabled) => {
      if (!user) {
        throw new Error("Sign in to save your pollution alert setting.");
      }

      const response = await savePollutionAlertsEnabledRequest(enabled);
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          alertsEnabled: response.data.alerts_enabled,
          alertsEnabledConfigured: true,
          browserAlertsEnabled: response.data.browser_alerts_enabled ?? previous.browserAlertsEnabled,
          alertsError: "",
        };
      });
      return response.data.alerts_enabled;
    },
    [user]
  );

  const savePollutionBrowserAlertsEnabled = useCallback(
    async (enabled) => {
      if (!user) {
        throw new Error("Sign in to save your browser notification setting.");
      }

      const response = await savePollutionBrowserAlertsEnabledRequest(enabled);
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          browserAlertsEnabled: response.data.browser_alerts_enabled,
          browserAlertsEnabledConfigured: true,
          alertsError: "",
        };
      });
      return response.data.browser_alerts_enabled;
    },
    [user]
  );

  const savePollutionEmailAlertSettings = useCallback(
    async (settings) => {
      if (!user) {
        throw new Error("Sign in to save email alert settings.");
      }
      const response = await savePollutionEmailAlertSettingsRequest(settings);
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          emailAlertsEnabled: response.data.email_alerts_enabled,
          emailAlertsEnabledConfigured: response.data.email_alerts_enabled_configured ?? true,
          emailAlertPreferences: response.data.email_alert_preferences,
          emailAlertPreferencesConfigured: response.data.email_alert_preferences_configured ?? true,
          emailAlertLocation: response.data.email_alert_location,
          registeredEmail: response.data.registered_email,
          emailVerified: response.data.email_verified,
          emailAlertStatus: response.data.email_alert_status,
          emailDeliveryConfigured:
            response.data.email_delivery_configured === true,
          alertsError: "",
        };
      });
      return response.data;
    },
    [user]
  );

  const saveAqiReportEmailSettings = useCallback(
    async (enabled) => {
      if (!user) {
        throw new Error("Sign in to save AQI report email settings.");
      }
      const response = await saveAqiReportEmailSettingsRequest(enabled);
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          aqiReportEmailsEnabled:
            response.data.aqi_report_emails_enabled,
          aqiReportEmailsEnabledConfigured: true,
          aqiReportEmailStatus:
            response.data.aqi_report_email_status,
          registeredEmail: response.data.registered_email,
          emailVerified: response.data.email_verified,
          emailDeliveryConfigured:
            response.data.email_delivery_configured === true,
          alertsError: "",
        };
      });
      return response.data;
    },
    [user]
  );

  const savePollutionNotificationSettings = useCallback(
    async (settings) => {
      if (!user) {
        throw new Error("Sign in to save notification settings.");
      }
      const response = await savePollutionNotificationSettingsRequest(settings);
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          alertsEnabled: response.data.alerts_enabled,
          alertsEnabledConfigured: response.data.alerts_enabled_configured ?? true,
          browserAlertsEnabled: response.data.browser_alerts_enabled ?? previous.browserAlertsEnabled,
          browserAlertsEnabledConfigured: response.data.browser_alerts_enabled_configured ?? previous.browserAlertsEnabledConfigured,
          emailAlertsEnabled: response.data.email_alerts_enabled,
          emailAlertsEnabledConfigured: response.data.email_alerts_enabled_configured ?? true,
          emailAlertPreferences: response.data.email_alert_preferences,
          emailAlertPreferencesConfigured: response.data.email_alert_preferences_configured ?? true,
          emailAlertLocation: response.data.email_alert_location,
          monitoringLocation: response.data.monitoring_location,
          emailDeliveryStatus: response.data.email_delivery_status || null,
          emailDeliveryConfigured:
            response.data.email_delivery_configured === true,
          registeredEmail: response.data.registered_email,
          emailVerified: response.data.email_verified,
          emailAlertStatus: response.data.email_alert_status,
          notifications: response.data.notifications || previous.notifications,
          unreadNotificationCount:
            response.data.unread_count ?? previous.unreadNotificationCount,
          workerStatus: response.data.worker_status || previous.workerStatus,
          alertsError: "",
        };
      });
      return response.data;
    },
    [user]
  );

  const markPollutionNotificationRead = useCallback(
    async (notificationId) => {
      if (!user) {
        throw new Error("Sign in to update notification history.");
      }
      const response = await markPollutionNotificationReadRequest(notificationId);
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          notifications: response.data.notifications || [],
          unreadNotificationCount: response.data.unread_count || 0,
          notificationsError: "",
        };
      });
    },
    [user]
  );

  const markAllPollutionNotificationsRead = useCallback(async () => {
    if (!user) {
      throw new Error("Sign in to update notification history.");
    }
    const response = await markAllPollutionNotificationsReadRequest();
    setState((previous) => {
      if (previous.user !== user) return previous;
      return {
        ...previous,
        notifications: response.data.notifications || [],
        unreadNotificationCount: response.data.unread_count || 0,
        notificationsError: "",
      };
    });
  }, [user]);

  const deletePollutionNotification = useCallback(
    async (notificationId) => {
      if (!user) {
        throw new Error("Sign in to update notification history.");
      }
      const response = await deletePollutionNotificationRequest(notificationId);
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          notifications: response.data.notifications || [],
          unreadNotificationCount: response.data.unread_count || 0,
          notificationsError: "",
        };
      });
    },
    [user]
  );

  const sendPollutionAlertTestEmail = useCallback(async () => {
    if (!user) {
      throw new Error("Sign in to send a notification test.");
    }
    const response = await sendPollutionAlertTestEmailRequest();
    if (response.data?.accepted !== true) {
      throw new Error(
        response.data?.message ||
          "The email provider did not confirm acceptance."
      );
    }
    setState((previous) => {
      if (previous.user !== user) return previous;
      return {
        ...previous,
        emailDeliveryStatus: {
          status: "sent",
          updated_at: new Date().toISOString(),
        },
      };
    });
    return response.data;
  }, [user]);

  const recordPollutionAlertEvent = useCallback(
    async (alerts) => {
      if (!user) {
        throw new Error("Sign in to save pollution alert history.");
      }

      const response = await recordPollutionAlertEventRequest(alerts);
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          alertsEnabled: response.data.alerts_enabled,
          alertHistory: response.data.alert_history,
          alertsError: "",
        };
      });
      return response.data;
    },
    [user]
  );

  const checkPollutionAlertNotification = useCallback(
    async (alertIds, location, channel = "in_app") => {
      if (!user) return false;
      const response = await checkPollutionAlertNotificationRequest(
        alertIds,
        location,
        channel
      );
      return response.data.should_notify;
    },
    [user]
  );

  const deletePollutionAlertHistoryEntry = useCallback(
    async (entryId) => {
      if (!user) {
        throw new Error("Sign in to update pollution alert history.");
      }

      const response =
        await deletePollutionAlertHistoryEntryRequest(entryId);
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          alertHistory: response.data.alert_history,
          notifications: response.data.notifications || [],
          unreadNotificationCount: response.data.unread_count || 0,
          alertsError: "",
        };
      });
    },
    [user]
  );

  const clearPollutionAlertHistory = useCallback(async () => {
    if (!user) {
      throw new Error("Sign in to update pollution alert history.");
    }

    const response = await clearPollutionAlertHistoryRequest();
    setState((previous) => {
      if (previous.user !== user) return previous;
      return {
        ...previous,
        alertHistory: response.data.alert_history,
        notifications: response.data.notifications || [],
        unreadNotificationCount: response.data.unread_count || 0,
        alertsError: "",
      };
    });
  }, [user]);

  const currentUserState = state.user === user ? state : null;
  const selectedLocation = useMemo(
    () => resolveAirQualityLocation(
      storedLocation || currentUserState?.airQualityLocation,
      currentUserState?.healthProfile?.main_location
    ),
    [
      currentUserState?.airQualityLocation,
      currentUserState?.healthProfile?.main_location,
      storedLocation,
    ]
  );
  const selectedLocationSource = selectedLocation.source === "fallback"
    ? "fallback"
    : selectedLocation.source === "device"
      ? "device"
      : selectedLocation.source === "manual"
        ? "manual"
        : "profile";
  const currentLocationActive =
    currentLocationState.storageKey === storageKey &&
    currentLocationState.active;
  const airQualityLocationLoading = Boolean(user) && (
    currentUserState === null ||
    currentUserState.airQualityLocationLoading
  );
  useEffect(() => {
    if (
      !user ||
      airQualityLocationLoading ||
      locationRestoreInFlight.current === storageKey
    ) {
      return undefined;
    }
    const backendLocation = currentUserState?.airQualityLocation;
    const locationMode =
      backendLocation?.location_mode ||
      storedLocation?.locationMode ||
      (storedLocation?.source === "device" ? "current" : null);
    if (locationMode !== "current" || selectedLocation.source !== "device") {
      return undefined;
    }
    locationRestoreInFlight.current = storageKey;
    setCurrentLocationState({ storageKey, active: true });
    let active = true;
    getCurrentBrowserPosition(window.navigator.geolocation, { maximumAge: 300000 })
      .then((position) => {
        if (!active) return;
        const refreshed = {
          ...selectedLocation,
          name: "My current location",
          latitude: position.latitude,
          longitude: position.longitude,
          timezone:
            Intl.DateTimeFormat().resolvedOptions().timeZone ||
            selectedLocation.timezone ||
            "UTC",
          source: "device",
          locationMode: "current",
        };
        updateSelectedLocation(refreshed, "gps");
      })
      .catch((error) => {
        if (!active) return;
        setLocationPersistenceError({
          storageKey,
          error: error.message,
        });
        setCurrentLocationState({ storageKey, active: false });
      });
    return () => {
      active = false;
    };
  }, [
    airQualityLocationLoading,
    currentUserState,
    selectedLocation,
    storageKey,
    storedLocation,
    updateSelectedLocation,
    user,
  ]);
  const value = useMemo(
    () => ({
      healthProfile: currentUserState?.healthProfile || null,
      healthProfileLoading: Boolean(user) && (
        currentUserState === null ||
        currentUserState.healthProfileLoading
      ),
      healthProfileError: currentUserState?.healthProfileError || "",
      airQualityLocation: currentUserState?.airQualityLocation || null,
      selectedLocation,
      selectedLocationSource,
      currentLocationActive,
      selectedLocationPersistenceError,
      airQualityLocationLoading,
      airQualityLocationError:
        currentUserState?.airQualityLocationError || "",
      profilePromptDismissed:
        currentUserState?.profilePromptDismissed || false,
      profileCompletion:
        currentUserState?.profileCompletion || null,
      profileCompletionLoading: Boolean(user) && (
        currentUserState === null ||
        currentUserState.profileCompletionLoading
      ),
      profileCompletionError:
        currentUserState?.profileCompletionError || "",
      householdProfile: currentUserState?.householdProfile || null,
      householdUpdatedAt: currentUserState?.householdUpdatedAt || null,
      householdPersonalizedGuidance:
        currentUserState?.householdPersonalizedGuidance || null,
      householdLoading: Boolean(user) && (
        currentUserState === null || currentUserState.householdLoading
      ),
      householdError: currentUserState?.householdError || "",
      activityPreferences:
        currentUserState?.activityPreferences || null,
      activityPreferencesLoading: Boolean(user) && (
        currentUserState === null ||
        currentUserState.activityPreferencesLoading
      ),
      activityPreferencesError:
        currentUserState?.activityPreferencesError || "",
      alertsEnabled: currentUserState?.alertsEnabled ?? true,
      alertsEnabledConfigured: currentUserState?.alertsEnabledConfigured ?? false,
      browserAlertsEnabled: currentUserState?.browserAlertsEnabled ?? false,
      browserAlertsEnabledConfigured: currentUserState?.browserAlertsEnabledConfigured ?? false,
      alertHistory: currentUserState?.alertHistory || [],
      emailAlertsEnabled: currentUserState?.emailAlertsEnabled ?? false,
      emailAlertsEnabledConfigured: currentUserState?.emailAlertsEnabledConfigured ?? false,
      emailAlertPreferences:
        currentUserState?.emailAlertPreferences || null,
      emailAlertPreferencesConfigured: currentUserState?.emailAlertPreferencesConfigured ?? false,
      emailAlertLocation: currentUserState?.emailAlertLocation || null,
      monitoringLocation: currentUserState?.monitoringLocation || null,
      registeredEmail: currentUserState?.registeredEmail || null,
      emailVerified: currentUserState?.emailVerified ?? false,
      emailAlertStatus:
        currentUserState?.emailAlertStatus || "disabled",
      aqiReportEmailsEnabled:
        currentUserState?.aqiReportEmailsEnabled ?? false,
      aqiReportEmailsEnabledConfigured:
        currentUserState?.aqiReportEmailsEnabledConfigured ?? false,
      aqiReportEmailStatus:
        currentUserState?.aqiReportEmailStatus || null,
      emailDeliveryStatus: currentUserState?.emailDeliveryStatus || null,
      emailDeliveryConfigured:
        currentUserState?.emailDeliveryConfigured ?? false,
      workerStatus:
        currentUserState?.workerStatus || { status: "unavailable" },
      notifications: currentUserState?.notifications || [],
      unreadNotificationCount:
        currentUserState?.unreadNotificationCount || 0,
      notificationsRefreshing:
        currentUserState?.notificationsRefreshing || false,
      notificationsError: currentUserState?.notificationsError || "",
      alertsLoading: Boolean(user) && (
        currentUserState === null || currentUserState.alertsLoading
      ),
      alertsError: currentUserState?.alertsError || "",
      isAuthenticated: Boolean(user),
      accountId: user?.id || null,
      saveHealthProfile,
      saveAirQualityLocation,
      updateSelectedLocation,
      resetAirQualityLocation,
      saveHouseholdProfile,
      deleteHouseholdProfile,
      completeProfileOnboarding,
      dismissProfileCompletion,
      saveActivityPreferences,
      createActivityScheduleEntry,
      updateActivityScheduleEntry,
      deleteActivityScheduleEntry,
      refreshActivityPreferences,
      deactivateCurrentLocation,
      savePollutionAlertsEnabled,
      savePollutionBrowserAlertsEnabled,
      savePollutionEmailAlertSettings,
      saveAqiReportEmailSettings,
      savePollutionNotificationSettings,
      markPollutionNotificationRead,
      markAllPollutionNotificationsRead,
      deletePollutionNotification,
      sendPollutionAlertTestEmail,
      refreshPollutionNotifications,
      recordPollutionAlertEvent,
      checkPollutionAlertNotification,
      deletePollutionAlertHistoryEntry,
      clearPollutionAlertHistory,
    }),
    [
      checkPollutionAlertNotification,
      completeProfileOnboarding,
      dismissProfileCompletion,
      clearPollutionAlertHistory,
      deletePollutionNotification,
      markAllPollutionNotificationsRead,
      markPollutionNotificationRead,
      currentUserState,
      airQualityLocationLoading,
      deletePollutionAlertHistoryEntry,
      recordPollutionAlertEvent,
      resetAirQualityLocation,
      selectedLocationPersistenceError,
      currentLocationActive,
      updateSelectedLocation,
      saveAirQualityLocation,
      selectedLocation,
      selectedLocationSource,
      saveActivityPreferences,
      createActivityScheduleEntry,
      updateActivityScheduleEntry,
      deleteActivityScheduleEntry,
      refreshActivityPreferences,
      deactivateCurrentLocation,
      saveHealthProfile,
      saveHouseholdProfile,
      deleteHouseholdProfile,
      savePollutionAlertsEnabled,
      savePollutionBrowserAlertsEnabled,
      savePollutionEmailAlertSettings,
      saveAqiReportEmailSettings,
      savePollutionNotificationSettings,
      sendPollutionAlertTestEmail,
      refreshPollutionNotifications,
      user,
    ]
  );

  return (
    <UserPreferencesContext.Provider value={value}>
      {children}
    </UserPreferencesContext.Provider>
  );
}
