import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  checkPollutionAlertNotification as checkPollutionAlertNotificationRequest,
  clearPollutionAlertHistory as clearPollutionAlertHistoryRequest,
  getActivityPreferences,
  getHealthProfile,
  getPollutionAlertPreferences,
  deletePollutionAlertHistoryEntry as deletePollutionAlertHistoryEntryRequest,
  recordPollutionAlertEvent as recordPollutionAlertEventRequest,
  saveActivityPreferences as saveActivityPreferencesRequest,
  saveHealthProfile as saveHealthProfileRequest,
  savePollutionAlertsEnabled as savePollutionAlertsEnabledRequest,
} from "../services/api";
import { useAuth } from "./useAuth";
import { UserPreferencesContext } from "./user-preferences-context";

export function UserPreferencesProvider({ children }) {
  const { user } = useAuth();

  const [state, setState] = useState({
    user: null,
    healthProfile: null,
    healthProfileLoading: false,
    healthProfileError: "",
    activityPreferences: null,
    activityPreferencesLoading: false,
    activityPreferencesError: "",
    alertsEnabled: true,
    alertHistory: [],
    alertsLoading: false,
    alertsError: "",
  });

  useEffect(() => {
    let active = true;

    if (!user) return undefined;

    Promise.allSettled([
      getHealthProfile(),
      getActivityPreferences(),
      getPollutionAlertPreferences(),
    ]).then(([healthResult, activityResult, alertsResult]) => {
      if (!active) return;

      if (healthResult.status === "rejected") {
        console.error(
          "Could not load your health profile:",
          healthResult.reason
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
        alertHistory:
          alertsResult.status === "fulfilled"
            ? alertsResult.value.data.alert_history
            : [],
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

  const saveHealthProfile = useCallback(
    async (healthProfile) => {
      if (!user) {
        throw new Error("Sign in to save your health profile.");
      }

      const response = await saveHealthProfileRequest(healthProfile);
      setState((previous) => {
        if (previous.user !== user) return previous;
        return {
          ...previous,
          healthProfile: response.data.health_profile,
          healthProfileLoading: false,
          healthProfileError: "",
        };
      });
      return response.data.health_profile;
    },
    [user]
  );

  const saveActivityPreferences = useCallback(
    async (activityPreferences) => {
      if (!user) {
        throw new Error("Sign in to save your activity preferences.");
      }

      const response = await saveActivityPreferencesRequest(
        activityPreferences
      );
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
          alertsError: "",
        };
      });
      return response.data.alerts_enabled;
    },
    [user]
  );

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
    async (alertIds) => {
      if (!user) return false;
      const response = await checkPollutionAlertNotificationRequest(alertIds);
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
        alertsError: "",
      };
    });
  }, [user]);

  const currentUserState = state.user === user ? state : null;
  const value = useMemo(
    () => ({
      healthProfile: currentUserState?.healthProfile || null,
      healthProfileLoading: Boolean(user) && (
        currentUserState === null ||
        currentUserState.healthProfileLoading
      ),
      healthProfileError: currentUserState?.healthProfileError || "",
      activityPreferences:
        currentUserState?.activityPreferences || null,
      activityPreferencesLoading: Boolean(user) && (
        currentUserState === null ||
        currentUserState.activityPreferencesLoading
      ),
      activityPreferencesError:
        currentUserState?.activityPreferencesError || "",
      alertsEnabled: currentUserState?.alertsEnabled ?? true,
      alertHistory: currentUserState?.alertHistory || [],
      alertsLoading: Boolean(user) && (
        currentUserState === null || currentUserState.alertsLoading
      ),
      alertsError: currentUserState?.alertsError || "",
      isAuthenticated: Boolean(user),
      accountId: user?.id || null,
      saveHealthProfile,
      saveActivityPreferences,
      savePollutionAlertsEnabled,
      recordPollutionAlertEvent,
      checkPollutionAlertNotification,
      deletePollutionAlertHistoryEntry,
      clearPollutionAlertHistory,
    }),
    [
      checkPollutionAlertNotification,
      clearPollutionAlertHistory,
      currentUserState,
      deletePollutionAlertHistoryEntry,
      recordPollutionAlertEvent,
      saveActivityPreferences,
      saveHealthProfile,
      savePollutionAlertsEnabled,
      user,
    ]
  );

  return (
    <UserPreferencesContext.Provider value={value}>
      {children}
    </UserPreferencesContext.Provider>
  );
}
