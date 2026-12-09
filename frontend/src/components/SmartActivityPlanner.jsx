
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity as ActivityIcon,
  Bike,
  BriefcaseBusiness,
  Check,
  Footprints,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  getForecast,
  getPersonalizedActivityThreshold,
} from "../services/api";
import { useUserPreferences } from "../contexts/user-preferences-context";
import { buildWeeklyScheduleRecommendations } from "../utils/activityPlanner";
import {
  formatScheduleHour,
  getScheduleAQIWarning,
  getScheduleLocalTime,
  hasWeeklyScheduleEntry,
  normalizeWeeklySchedule,
  COMMON_SCHEDULE_DURATIONS,
  updateWeeklyScheduleEntry,
  updateDateSpecificScheduleEntry,
  WEEKDAYS,
} from "../utils/weeklySchedule";

const ACTIVITY_LABELS = {
  walking: "Walking",
  running: "Running",
  cycling: "Cycling",
  jogging: "Jogging",
  outdoor_work: "Outdoor Exercise",
};

const ACTIVITY_ICONS = {
  walking: Footprints,
  running: ActivityIcon,
  cycling: Bike,
  outdoor_work: BriefcaseBusiness,
};

const EMPTY_ACTIVITY_PREFERENCES = Object.freeze({});
const EMPTY_FORECAST = Object.freeze([]);
const FORECAST_REFRESH_INTERVAL_MS = 15 * 60 * 1000;
const CUSTOM_ACTIVITY = "custom";

function getAQICategory(aqi) {
  if (aqi <= 50) return "Good";
  if (aqi <= 100) return "Moderate";
  if (aqi <= 150) return "Unhealthy for sensitive groups";
  if (aqi <= 200) return "Unhealthy";
  if (aqi <= 300) return "Very unhealthy";
  return "Hazardous";
}

function formatTime(dateString, timeZone) {
  return new Date(dateString).toLocaleTimeString([], {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatScheduledDate(dateString) {
  const date = new Date(`${dateString}T12:00:00Z`);
  if (!Number.isFinite(date.getTime())) return "Date unavailable";
  return date.toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function getPersonalizedGuidance(slot) {
  return (
    `Every forecast hour covering this ${slot.durationMinutes}-minute slot ` +
    `is at or below the activity-specific planning boundary of ${slot.threshold} AQI.`
  );
}

function getNoSlotReason(reason) {
  const messages = {
    no_forecast:
      "Forecast coverage does not include a complete activity-duration window. Missing values are not treated as clean air.",
    threshold:
      "No full-duration forecast window meets this activity's planning threshold.",
    conflict:
      "All otherwise suitable forecast windows overlap another saved activity.",
    insufficient_time:
      "No full-duration activity window remains on this date.",
    past:
      "This scheduled date has passed. Past time slots are not recommended.",
    threshold_unavailable:
      "An account-based activity threshold could not be loaded, so no time was recommended.",
  };
  return messages[reason] || messages.no_forecast;
}

function getScheduleActivityLabel(entry) {
  return entry.activity === CUSTOM_ACTIVITY
    ? entry.custom_activity_name || "Custom activity"
    : ACTIVITY_LABELS[entry.activity] || "Activity";
}

function getRecommendedScheduleEntry(slot) {
  const startTimestamp = Date.parse(slot.start);
  const endTimestamp = Date.parse(slot.end);
  const nowTimestamp = Date.now();

  if (
    !Number.isFinite(startTimestamp) ||
    !Number.isFinite(endTimestamp) ||
    !/(?:Z|[+-]\d{2}:\d{2})$/i.test(slot.start || "") ||
    !/(?:Z|[+-]\d{2}:\d{2})$/i.test(slot.end || "") ||
    startTimestamp <= nowTimestamp ||
    endTimestamp <= startTimestamp ||
    endTimestamp - startTimestamp !== slot.durationMinutes * 60 * 1000 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(slot.scheduledDate || "") ||
    !slot.timeZone
  ) {
    throw new Error("This recommended time is no longer valid. Choose another slot.");
  }

  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: slot.timeZone,
    weekday: "long",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

  const getParts = (timestamp) =>
    Object.fromEntries(
      formatter
        .formatToParts(new Date(timestamp))
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, part.value])
    );

  const startParts = getParts(startTimestamp);
  const endParts = getParts(endTimestamp);

  const localStartDate =
    `${startParts.year}-${startParts.month}-${startParts.day}`;

  if (
    localStartDate !== slot.scheduledDate ||
    startParts.weekday.toLowerCase() !== slot.day
  ) {
    throw new Error("The recommended slot date no longer matches your schedule.");
  }

  const startHour = Number(startParts.hour);
  const endDate = `${endParts.year}-${endParts.month}-${endParts.day}`;

  const roundedEndHour =
    endDate !== slot.scheduledDate
      ? 24
      : Number(endParts.hour) + (Number(endParts.minute) > 0 ? 1 : 0);

  return {
    day: slot.day,
    activity: slot.activity,
    start_hour: startHour,
    end_hour: Math.min(24, Math.max(startHour + 1, roundedEndHour)),
    duration_minutes: slot.durationMinutes,
    notes: "",
    scheduled_date: slot.scheduledDate,
    start_time: new Date(startTimestamp).toISOString(),
    end_time: new Date(endTimestamp).toISOString(),
    time_zone: slot.timeZone,
  };
}

function getThresholdKey(activity, durationMinutes) {
  return `${activity}:${durationMinutes}`;
}

function getScheduleEntryDetails(entry) {
  return {
    day: entry.day,
    activity: entry.activity,
    custom_activity_name: entry.custom_activity_name || "",
    start_hour: Number(entry.start_hour),
    end_hour: Number(entry.end_hour),
    duration_minutes: Number(entry.duration_minutes),
    notes: entry.notes || "",
    scheduled_date: entry.scheduled_date || "",
    start_time: entry.start_time || "",
    end_time: entry.end_time || "",
    time_zone: entry.time_zone || "",
  };
}

function scheduleEntryMatches(first, second) {
  return (
    JSON.stringify(getScheduleEntryDetails(first)) ===
    JSON.stringify(getScheduleEntryDetails(second))
  );
}

function getActivityIcon(activity) {
  return ACTIVITY_ICONS[activity] || ActivityIcon;
}

function isSlotAlreadyScheduled(schedule, slot) {
  try {
    return hasWeeklyScheduleEntry(schedule, getRecommendedScheduleEntry(slot));
  } catch {
    return false;
  }
}

function SmartActivityPlanner() {
  const {
    healthProfile: savedHealthProfile,
    healthProfileLoading,
    selectedLocation,
    airQualityLocationLoading,
    activityPreferences: savedActivityPreferences,
    activityPreferencesLoading,
    activityPreferencesError,
    createActivityScheduleEntry,
    updateActivityScheduleEntry,
    deleteActivityScheduleEntry,
    refreshActivityPreferences,
  } = useUserPreferences();

  const activityPreferences =
    savedActivityPreferences || EMPTY_ACTIVITY_PREFERENCES;

  const healthProfile = useMemo(
    () => savedHealthProfile || {},
    [savedHealthProfile]
  );

  const [forecastState, setForecastState] = useState({
    locationKey: "",
    forecast: [],
    timeZone: "",
    status: "loading",
    error: "",
  });

  const [planningNow, setPlanningNow] = useState(() => new Date());
  const [scheduleError, setScheduleError] = useState("");
  const [scheduleValidationErrors, setScheduleValidationErrors] = useState([]);
  const [scheduleMessage, setScheduleMessage] = useState("");
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [isEditingSchedule, setIsEditingSchedule] = useState(false);
  const [editingScheduleEntryIndex, setEditingScheduleEntryIndex] = useState(null);
  const [draftSchedule, setDraftSchedule] = useState(null);
  const scheduleSaveInProgress = useRef(false);

  const [thresholdState, setThresholdState] = useState({
    profile: null,
    signature: "",
    values: {},
    error: "",
  });

  const nextScheduleDraftId = useRef(0);

  // Add Activity modal state.
  const [isAddActivityModalOpen, setIsAddActivityModalOpen] = useState(false);
  const [newActivityError, setNewActivityError] = useState("");
  const [newActivityDraft, setNewActivityDraft] = useState({
    day: "monday",
    activity: "walking",
    custom_activity_name: "",
    start_hour: "7",
    end_hour: "8",
    duration_minutes: "30",
    notes: "",
  });

  useEffect(() => {
    const refreshCurrentTime = () => setPlanningNow(new Date());

    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") refreshCurrentTime();
    };

    const timer = window.setInterval(refreshCurrentTime, 60 * 1000);
    window.addEventListener("focus", refreshCurrentTime);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshCurrentTime);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, []);

  const withDraftId = (entry) => ({
    ...entry,
    _draftId:
      entry._draftId || `weekly-schedule-entry-${++nextScheduleDraftId.current}`,
  });

  const beginScheduleSave = () => {
    if (scheduleSaveInProgress.current) return false;
    scheduleSaveInProgress.current = true;
    setSavingPreferences(true);
    return true;
  };

  const endScheduleSave = () => {
    scheduleSaveInProgress.current = false;
    setSavingPreferences(false);
  };

  const legacyActivity = activityPreferences.activity;
  const legacyDuration = activityPreferences.duration;

  const savedSchedule = useMemo(() => {
    if (Array.isArray(activityPreferences.schedule)) {
      return activityPreferences.schedule.map((entry) => ({
        ...entry,
        day:
          typeof entry.day === "string"
            ? entry.day.trim().toLowerCase()
            : entry.day,
      }));
    }

    if (legacyActivity) {
      return [
        {
          day: "monday",
          activity: legacyActivity,
          start_hour: 6,
          end_hour: 8,
          duration_minutes: (legacyDuration || 1) * 60,
        },
      ];
    }

    return [];
  }, [activityPreferences, legacyActivity, legacyDuration]);

  const schedule = draftSchedule ?? savedSchedule;

  const getScheduleFieldError = (index, field) =>
    scheduleValidationErrors.find(
      (errorItem) => errorItem.index === index && errorItem.field === field
    )?.message || "";

  const forecastLocationKey =
    `${selectedLocation.latitude},${selectedLocation.longitude}`;

  const hasCurrentLocationForecast =
    forecastState.locationKey === forecastLocationKey;

  const forecast = hasCurrentLocationForecast
    ? forecastState.forecast
    : EMPTY_FORECAST;

  const loading =
    !hasCurrentLocationForecast || forecastState.status === "loading";

  const error = hasCurrentLocationForecast ? forecastState.error : "";

  const thresholdSignature = useMemo(() => {
    const requestKeys = new Set();

    for (const rawEntry of savedSchedule) {
      const { schedule: [entry] = [] } = normalizeWeeklySchedule([rawEntry]);

      if (!entry || entry.activity === CUSTOM_ACTIVITY) continue;

      requestKeys.add(
        getThresholdKey(entry.activity, entry.duration_minutes)
      );
    }

    return [...requestKeys].sort().join("|");
  }, [savedSchedule]);

  const thresholdRequests = useMemo(
    () =>
      thresholdSignature
        ? thresholdSignature.split("|").map((key) => {
            const separatorIndex = key.lastIndexOf(":");

            return {
              key,
              activity: key.slice(0, separatorIndex),
              durationMinutes: Number(key.slice(separatorIndex + 1)),
            };
          })
        : [],
    [thresholdSignature]
  );

  const thresholdStateMatches =
    thresholdState.profile === healthProfile &&
    thresholdState.signature === thresholdSignature;

  const activityThresholds = useMemo(
    () => (thresholdStateMatches ? thresholdState.values : {}),
    [thresholdState.values, thresholdStateMatches]
  );

  const thresholdsError = thresholdStateMatches ? thresholdState.error : "";

  const thresholdsLoading =
    !healthProfileLoading &&
    thresholdRequests.length > 0 &&
    !thresholdStateMatches;

  const startEditingSchedule = (index = -1) => {
    if (!draftSchedule) {
      setDraftSchedule(savedSchedule.map((entry) => withDraftId(entry)));
    }

    setIsEditingSchedule(true);
    setEditingScheduleEntryIndex(index);
    setScheduleError("");
    setScheduleValidationErrors([]);
    setScheduleMessage("");
  };

  const cancelEditingSchedule = () => {
    if (!window.confirm("Discard your unsaved weekly schedule changes?")) return;

    setDraftSchedule(null);
    setIsEditingSchedule(false);
    setEditingScheduleEntryIndex(null);
    setScheduleError("");
    setScheduleValidationErrors([]);
    setScheduleMessage("");
  };

  const saveSchedule = async () => {
    if (scheduleSaveInProgress.current) return;

    const result = normalizeWeeklySchedule(schedule);

    if (!result.schedule) {
      setScheduleError(result.error);
      setScheduleValidationErrors(result.errors || []);
      setScheduleMessage("");
      return;
    }

    if (!beginScheduleSave()) return;

    setScheduleError("");
    setScheduleValidationErrors([]);
    setScheduleMessage("");

    try {
      const nextIds = new Set(
        result.schedule.map((entry) => entry.id).filter(Boolean)
      );

      const removedEntries = savedSchedule.filter(
        (entry) => entry.id && !nextIds.has(entry.id)
      );

      const changedEntries = result.schedule.filter((entry) => {
        if (!entry.id) return false;

        const previous = savedSchedule.find(
          (item) => item.id === entry.id
        );

        return previous && !scheduleEntryMatches(previous, entry);
      });

      const addedEntries = result.schedule.filter((entry) => !entry.id);

      for (const entry of removedEntries) {
        await deleteActivityScheduleEntry(entry.id);
      }

      for (const entry of changedEntries) {
        await updateActivityScheduleEntry(entry.id, entry);
      }

      for (const entry of addedEntries) {
        await createActivityScheduleEntry(entry);
      }

      const refreshed = await refreshActivityPreferences();
      const confirmed = normalizeWeeklySchedule(refreshed?.schedule);
      const persistedSchedule = confirmed.schedule;

      if (
        !persistedSchedule ||
        persistedSchedule.length !== result.schedule.length ||
        result.schedule.some((expected) =>
          !persistedSchedule.some((actual) =>
            expected.id
              ? actual.id === expected.id &&
                scheduleEntryMatches(expected, actual)
              : scheduleEntryMatches(expected, actual)
          )
        )
      ) {
        throw new Error("The server did not confirm all schedule changes.");
      }

      setDraftSchedule(null);
      setIsEditingSchedule(false);
      setEditingScheduleEntryIndex(null);
      setScheduleMessage("Your weekly schedule has been saved.");
    } catch (requestError) {
      try {
        await refreshActivityPreferences();
        setDraftSchedule(null);
        setIsEditingSchedule(false);
        setEditingScheduleEntryIndex(null);
      } catch (refreshError) {
        console.error(
          "Could not reload the saved activity schedule:",
          refreshError
        );
      }

      setScheduleError(
        requestError.response?.data?.error ||
          requestError.message ||
          "Unable to save your weekly schedule. The latest saved schedule has been reloaded."
      );
    } finally {
      endScheduleSave();
    }
  };

  const updateScheduleEntry = (index, field, value) => {
    setScheduleValidationErrors([]);
    setScheduleError("");

    setDraftSchedule((previous) => {
      if (
        previous[index]?.scheduled_date &&
        ["scheduled_date", "start_time_local", "duration_minutes"].includes(field)
      ) {
        return updateDateSpecificScheduleEntry(previous, index, field, value);
      }

      return updateWeeklyScheduleEntry(previous, index, field, value);
    });
  };

  // Open the centered Add Activity modal.
  const addScheduleEntry = (day = "monday") => {
    if (
      savingPreferences ||
      activityPreferencesLoading ||
      activityPreferencesError ||
      schedule.length >= 21
    ) {
      return;
    }

    setNewActivityDraft({
      day: WEEKDAYS.includes(day) ? day : "monday",
      activity: "walking",
      custom_activity_name: "",
      start_hour: "7",
      end_hour: "8",
      duration_minutes: "30",
      notes: "",
    });

    setNewActivityError("");
    setIsAddActivityModalOpen(true);
  };

  // Add the new activity to the unsaved draft.
  const saveNewActivity = () => {
    const entry = {
      day: newActivityDraft.day,
      activity: newActivityDraft.activity,
      custom_activity_name:
        newActivityDraft.activity === CUSTOM_ACTIVITY
          ? newActivityDraft.custom_activity_name.trim()
          : "",
      start_hour: Number(newActivityDraft.start_hour),
      end_hour: Number(newActivityDraft.end_hour),
      duration_minutes: Number(newActivityDraft.duration_minutes),
      notes: newActivityDraft.notes.trim(),
    };

    const existingWithIds = schedule.map((item) => withDraftId(item));
    const validation = normalizeWeeklySchedule([...existingWithIds, entry]);

    if (!validation.schedule) {
      setNewActivityError(
        validation.error || "Please check the activity details."
      );
      return;
    }

    setDraftSchedule([
      ...existingWithIds,
      withDraftId(entry),
    ]);

    setIsEditingSchedule(true);
    setEditingScheduleEntryIndex(null);
    setScheduleError("");
    setScheduleValidationErrors([]);
    setScheduleMessage("");
    setNewActivityError("");
    setIsAddActivityModalOpen(false);
  };

  const removeScheduleEntry = (index) => {
    if (savingPreferences) return;

    const entry = schedule[index];

    if (
      !window.confirm(
        `Remove ${getScheduleActivityLabel(entry)} from ${entry.day}?`
      )
    ) {
      return;
    }

    setDraftSchedule((previous) =>
      previous.filter((_, entryIndex) => entryIndex !== index)
    );

    if (editingScheduleEntryIndex === index) {
      setEditingScheduleEntryIndex(null);
    } else if (editingScheduleEntryIndex > index) {
      setEditingScheduleEntryIndex(editingScheduleEntryIndex - 1);
    }

    setScheduleError("");
    setScheduleMessage("");
  };

  const removeSavedScheduleEntry = async (entryId) => {
    if (scheduleSaveInProgress.current) return;

    const entry = savedSchedule.find((item) => item.id === entryId);

    if (!entry) {
      setScheduleError(
        "This saved activity could not be identified. Reload the schedule and try again."
      );
      return;
    }

    if (
      !window.confirm(
        `Remove ${getScheduleActivityLabel(entry)} from ${entry.day}?`
      )
    ) {
      return;
    }

    if (!beginScheduleSave()) return;

    setScheduleError("");
    setScheduleMessage("");

    let deleteConfirmed = false;

    try {
      await deleteActivityScheduleEntry(entryId);
      deleteConfirmed = true;

      const refreshed = await refreshActivityPreferences();
      const remaining = normalizeWeeklySchedule(refreshed?.schedule);

      if (
        !remaining.schedule ||
        remaining.schedule.some((item) => item.id === entryId)
      ) {
        throw new Error(
          "The server did not confirm removal of this activity."
        );
      }

      setScheduleMessage("Activity removed from your weekly schedule.");
    } catch (requestError) {
      if (deleteConfirmed) {
        setScheduleMessage(
          "Activity removed. The saved schedule could not be refreshed; reload to verify it."
        );
      }

      try {
        await refreshActivityPreferences();
      } catch (refreshError) {
        console.error(
          "Could not reload the saved activity schedule:",
          refreshError
        );
      }

      setScheduleError(
        requestError.response?.data?.error ||
          requestError.message ||
          "Unable to update your weekly schedule. Please try again."
      );
    } finally {
      endScheduleSave();
    }
  };

  // Fetch AQI forecast.
  useEffect(() => {
    if (airQualityLocationLoading || healthProfileLoading) return undefined;

    let active = true;
    let requestPending = false;

    const fetchForecast = async () => {
      if (!active || requestPending) return;

      requestPending = true;

      try {
        const response = await getForecast(selectedLocation);

        if (!active) return;

        setForecastState({
          locationKey: forecastLocationKey,
          forecast: response.data.forecast || [],
          timeZone:
            response.data.timezone && response.data.timezone !== "auto"
              ? response.data.timezone
              : selectedLocation.timezone &&
                  selectedLocation.timezone !== "auto"
                ? selectedLocation.timezone
                : "UTC",
          status: "loaded",
          error: "",
        });
      } catch (err) {
        if (!active) return;

        console.error("Planner forecast error:", err);

        setForecastState({
          locationKey: forecastLocationKey,
          forecast: [],
          timeZone: "",
          status: "error",
          error: "Unable to load forecast data.",
        });
      } finally {
        requestPending = false;
      }
    };

    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") {
        void fetchForecast();
      }
    };

    const timer = window.setTimeout(refreshIfVisible, 0);

    const interval = window.setInterval(
      refreshIfVisible,
      FORECAST_REFRESH_INTERVAL_MS
    );

    window.addEventListener("focus", refreshIfVisible);
    document.addEventListener("visibilitychange", refreshIfVisible);

    return () => {
      active = false;
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshIfVisible);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [
    airQualityLocationLoading,
    forecastLocationKey,
    healthProfileLoading,
    selectedLocation,
  ]);

  useEffect(() => {
    let active = true;

    if (healthProfileLoading) {
      return () => {
        active = false;
      };
    }

    if (!thresholdRequests.length) {
      return () => {
        active = false;
      };
    }

    Promise.all(
      thresholdRequests.map(async (request) => {
        const response = await getPersonalizedActivityThreshold(
          request.activity,
          request.durationMinutes
        );

        return [request.key, response.data];
      })
    )
      .then((results) => {
        if (!active) return;

        setThresholdState({
          profile: healthProfile,
          signature: thresholdSignature,
          values: Object.fromEntries(results),
          error: "",
        });
      })
      .catch((requestError) => {
        if (!active) return;

        console.error(
          "Could not load personalized activity boundaries:",
          requestError
        );

        setThresholdState({
          profile: healthProfile,
          signature: thresholdSignature,
          values: {},
          error:
            requestError.response?.data?.error ||
            "Unable to load account-based activity guidance.",
        });
      });

    return () => {
      active = false;
    };
  }, [
    healthProfile,
    healthProfileLoading,
    thresholdRequests,
    thresholdSignature,
  ]);

  // Recommendations use only the last backend-confirmed schedule.
  const recommendedSlots = useMemo(() => {
    return buildWeeklyScheduleRecommendations(
      savedSchedule,
      forecast,
      activityThresholds,
      {
        now: planningNow,
        timeZone: forecastState.timeZone || "UTC",
        forecastStatus: loading ? "loading" : error ? "error" : "loaded",
        thresholdsLoading: healthProfileLoading || thresholdsLoading,
      }
    );
  }, [
    forecast,
    savedSchedule,
    activityThresholds,
    error,
    forecastState.timeZone,
    healthProfileLoading,
    loading,
    planningNow,
    thresholdsLoading,
  ]);

  const scheduleDataLoading =
    activityPreferencesLoading && savedActivityPreferences == null;

  const scheduleUnavailable =
    Boolean(activityPreferencesError) &&
    savedActivityPreferences == null;

  const scheduleInteractionDisabled =
    savingPreferences ||
    activityPreferencesLoading ||
    Boolean(activityPreferencesError);

  return (
    <section className="planner-section">
      {thresholdsError && (
        <p className="error-message" role="alert">
          {thresholdsError}
        </p>
      )}

      <div className="weekly-schedule" id="weekly-schedule" tabIndex="-1">
        <div className="weekly-schedule-heading">
          <div>
            <h2>My Saved Weekly Schedule</h2>
            <p>
              Plan your activities by weekday. Changes are saved to your account.
            </p>
          </div>

          <div className="weekly-schedule-heading-actions">
            {isEditingSchedule && (
              <span className="weekly-schedule-unsaved" role="status">
                Unsaved changes
              </span>
            )}

            <span className="weekly-schedule-count">
              {schedule.length}{" "}
              {schedule.length === 1 ? "activity" : "activities"}
            </span>

            <button
              type="button"
              className="btn-secondary weekly-schedule-create"
              disabled={
                scheduleInteractionDisabled ||
                schedule.length >= 21 ||
                Boolean(activityPreferencesError)
              }
              onClick={() => addScheduleEntry("monday")}
            >
              <Plus size={16} aria-hidden="true" />
              {schedule.length === 0
                ? "Create Weekly Schedule"
                : "Add Activity"}
            </button>
          </div>
        </div>

        {activityPreferencesError && (
          <p className="error-message" role="alert">
            {activityPreferencesError} Existing activities are unavailable;
            schedule controls are read-only until the connection is restored.
          </p>
        )}

        {scheduleDataLoading && (
          <p className="planner-note" role="status">
            Loading your saved schedule…
          </p>
        )}

        <div className="weekly-schedule-list">
          {WEEKDAYS.map((day) => {
            const dayEntries = schedule
              .map((entry, index) => ({ entry, index }))
              .filter(({ entry }) => entry.day === day);

            return (
              <section className="weekly-schedule-day" key={day}>
                <div className="weekly-schedule-day-heading">
                  <h3>
                    {day.charAt(0).toUpperCase() + day.slice(1)}
                  </h3>

                  <button
                    type="button"
                    className="weekly-schedule-add"
                    disabled={
                      scheduleInteractionDisabled || schedule.length >= 21
                    }
                    onClick={() => addScheduleEntry(day)}
                  >
                    <Plus size={15} aria-hidden="true" />
                    Add Activity
                  </button>
                </div>

                {dayEntries.length === 0 ? (
                  !scheduleDataLoading &&
                    !scheduleUnavailable && (
                      <p className="weekly-schedule-empty">
                        No activities planned. Add one for {day}.
                      </p>
                    )
                ) : (
                  dayEntries.map(({ entry, index }) => {
                    const Icon = getActivityIcon(entry.activity);
                    const activityLabel = getScheduleActivityLabel(entry);

                    const isRowEditing =
                      isEditingSchedule &&
                      (editingScheduleEntryIndex === -1 ||
                        editingScheduleEntryIndex === index);

                    const isPresetDuration =
                      entry.duration_minutes !== "" &&
                      COMMON_SCHEDULE_DURATIONS.includes(
                        Number(entry.duration_minutes)
                      );

                    const threshold =
                      activityThresholds[
                        getThresholdKey(
                          entry.activity,
                          entry.duration_minutes
                        )
                      ]?.recommended_aqi_threshold;

                    const warning = getScheduleAQIWarning(
                      entry,
                      forecast,
                      threshold
                    );

                    return (
                      <div
                        className="weekly-schedule-item"
                        key={entry._draftId || `${day}-${index}`}
                      >
                        <div
                          className={`weekly-schedule-row ${
                            isRowEditing
                              ? "weekly-schedule-row--editing"
                              : "weekly-schedule-row--view"
                          }`}
                        >
                          {isRowEditing ? (
                            <>
                              {entry.scheduled_date ? (
                                <label className="weekly-schedule-field">
                                  <span>Scheduled date</span>
                                  <input
                                    type="date"
                                    value={
                                      entry._draftScheduledDate ??
                                      entry.scheduled_date
                                    }
                                    aria-invalid={Boolean(
                                      getScheduleFieldError(
                                        index,
                                        "scheduled_date"
                                      )
                                    )}
                                    disabled={scheduleInteractionDisabled}
                                    onChange={(event) =>
                                      updateScheduleEntry(
                                        index,
                                        "scheduled_date",
                                        event.target.value
                                      )
                                    }
                                  />
                                  {getScheduleFieldError(
                                    index,
                                    "scheduled_date"
                                  ) && (
                                    <small
                                      className="weekly-schedule-field-error"
                                      role="alert"
                                    >
                                      {getScheduleFieldError(
                                        index,
                                        "scheduled_date"
                                      )}
                                    </small>
                                  )}
                                </label>
                              ) : (
                                <label className="weekly-schedule-field">
                                  <span>Day</span>
                                  <select
                                    value={entry.day}
                                    aria-invalid={Boolean(
                                      getScheduleFieldError(index, "day")
                                    )}
                                    disabled={scheduleInteractionDisabled}
                                    onChange={(event) =>
                                      updateScheduleEntry(
                                        index,
                                        "day",
                                        event.target.value
                                      )
                                    }
                                  >
                                    {WEEKDAYS.map((weekday) => (
                                      <option value={weekday} key={weekday}>
                                        {weekday.charAt(0).toUpperCase() +
                                          weekday.slice(1)}
                                      </option>
                                    ))}
                                  </select>
                                  {getScheduleFieldError(index, "day") && (
                                    <small
                                      className="weekly-schedule-field-error"
                                      role="alert"
                                    >
                                      {getScheduleFieldError(index, "day")}
                                    </small>
                                  )}
                                </label>
                              )}

                              <label className="weekly-schedule-field">
                                <span>Activity</span>
                                <select
                                  value={entry.activity}
                                  aria-invalid={Boolean(
                                    getScheduleFieldError(index, "activity")
                                  )}
                                  disabled={scheduleInteractionDisabled}
                                  onChange={(event) =>
                                    updateScheduleEntry(
                                      index,
                                      "activity",
                                      event.target.value
                                    )
                                  }
                                >
                                  {Object.entries(ACTIVITY_LABELS).map(
                                    ([value, label]) => (
                                      <option value={value} key={value}>
                                        {label}
                                      </option>
                                    )
                                  )}
                                  <option value={CUSTOM_ACTIVITY}>
                                    Custom Activity
                                  </option>
                                </select>
                                {getScheduleFieldError(index, "activity") && (
                                  <small
                                    className="weekly-schedule-field-error"
                                    role="alert"
                                  >
                                    {getScheduleFieldError(index, "activity")}
                                  </small>
                                )}
                              </label>

                              {entry.activity === CUSTOM_ACTIVITY && (
                                <label className="weekly-schedule-field">
                                  <span>Activity name</span>
                                  <input
                                    type="text"
                                    maxLength="80"
                                    required
                                    aria-required="true"
                                    aria-invalid={Boolean(
                                      getScheduleFieldError(
                                        index,
                                        "custom_activity_name"
                                      )
                                    )}
                                    placeholder="e.g. Gardening"
                                    value={entry.custom_activity_name || ""}
                                    disabled={scheduleInteractionDisabled}
                                    onChange={(event) =>
                                      updateScheduleEntry(
                                        index,
                                        "custom_activity_name",
                                        event.target.value
                                      )
                                    }
                                  />
                                  {getScheduleFieldError(
                                    index,
                                    "custom_activity_name"
                                  ) && (
                                    <small
                                      className="weekly-schedule-field-error"
                                      role="alert"
                                    >
                                      {getScheduleFieldError(
                                        index,
                                        "custom_activity_name"
                                      )}
                                    </small>
                                  )}
                                </label>
                              )}

                              <label className="weekly-schedule-field">
                                <span>Start time</span>

                                {entry.scheduled_date ? (
                                  <input
                                    type="time"
                                    value={
                                      entry._draftStartTime ??
                                      getScheduleLocalTime(
                                        entry.start_time,
                                        entry.time_zone
                                      )
                                    }
                                    aria-invalid={Boolean(
                                      getScheduleFieldError(
                                        index,
                                        "start_time"
                                      )
                                    )}
                                    disabled={scheduleInteractionDisabled}
                                    onChange={(event) =>
                                      updateScheduleEntry(
                                        index,
                                        "start_time_local",
                                        event.target.value
                                      )
                                    }
                                  />
                                ) : (
                                  <select
                                    value={entry.start_hour}
                                    aria-invalid={Boolean(
                                      getScheduleFieldError(index, "start_hour")
                                    )}
                                    disabled={scheduleInteractionDisabled}
                                    onChange={(event) =>
                                      updateScheduleEntry(
                                        index,
                                        "start_hour",
                                        event.target.value
                                      )
                                    }
                                  >
                                    {Array.from(
                                      { length: 24 },
                                      (_, hour) => (
                                        <option value={hour} key={hour}>
                                          {formatScheduleHour(hour)}
                                        </option>
                                      )
                                    )}
                                  </select>
                                )}

                                {getScheduleFieldError(index, "start_hour") && (
                                  <small
                                    className="weekly-schedule-field-error"
                                    role="alert"
                                  >
                                    {getScheduleFieldError(
                                      index,
                                      "start_hour"
                                    )}
                                  </small>
                                )}

                                {getScheduleFieldError(index, "start_time") && (
                                  <small
                                    className="weekly-schedule-field-error"
                                    role="alert"
                                  >
                                    {getScheduleFieldError(index, "start_time")}
                                  </small>
                                )}
                              </label>

                              {entry.scheduled_date ? (
                                <label className="weekly-schedule-field">
                                  <span>Calculated end time</span>
                                  <output>
                                    {entry._draftStartTime !== undefined
                                      ? "Update the start time to calculate the end."
                                      : formatTime(
                                          entry.end_time,
                                          entry.time_zone
                                        )}
                                  </output>
                                </label>
                              ) : (
                                <label className="weekly-schedule-field">
                                  <span>Preferred window ends</span>
                                  <select
                                    value={entry.end_hour}
                                    aria-invalid={Boolean(
                                      getScheduleFieldError(index, "end_hour")
                                    )}
                                    disabled={scheduleInteractionDisabled}
                                    onChange={(event) =>
                                      updateScheduleEntry(
                                        index,
                                        "end_hour",
                                        event.target.value
                                      )
                                    }
                                  >
                                    {Array.from(
                                      { length: 24 },
                                      (_, hour) => hour + 1
                                    ).map((hour) => (
                                      <option value={hour} key={hour}>
                                        {formatScheduleHour(hour)}
                                      </option>
                                    ))}
                                  </select>

                                  {getScheduleFieldError(index, "end_hour") && (
                                    <small
                                      className="weekly-schedule-field-error"
                                      role="alert"
                                    >
                                      {getScheduleFieldError(
                                        index,
                                        "end_hour"
                                      )}
                                    </small>
                                  )}
                                </label>
                              )}

                              <label className="weekly-schedule-field">
                                <span>Duration (minutes)</span>
                                <select
                                  value={
                                    isPresetDuration
                                      ? String(entry.duration_minutes)
                                      : "custom"
                                  }
                                  aria-invalid={Boolean(
                                    getScheduleFieldError(
                                      index,
                                      "duration_minutes"
                                    )
                                  )}
                                  disabled={scheduleInteractionDisabled}
                                  onChange={(event) =>
                                    updateScheduleEntry(
                                      index,
                                      "duration_minutes",
                                      event.target.value === "custom"
                                        ? ""
                                        : event.target.value
                                    )
                                  }
                                >
                                  {COMMON_SCHEDULE_DURATIONS.map(
                                    (duration) => (
                                      <option
                                        value={duration}
                                        key={duration}
                                      >
                                        {duration} minutes
                                      </option>
                                    )
                                  )}
                                  <option value="custom">
                                    Custom duration…
                                  </option>
                                </select>

                                {!isPresetDuration && (
                                  <input
                                    type="number"
                                    min="1"
                                    max="360"
                                    step="1"
                                    aria-label="Custom duration in minutes"
                                    aria-invalid={Boolean(
                                      getScheduleFieldError(
                                        index,
                                        "duration_minutes"
                                      )
                                    )}
                                    value={entry.duration_minutes}
                                    disabled={scheduleInteractionDisabled}
                                    onChange={(event) =>
                                      updateScheduleEntry(
                                        index,
                                        "duration_minutes",
                                        event.target.value
                                      )
                                    }
                                  />
                                )}

                                {getScheduleFieldError(
                                  index,
                                  "duration_minutes"
                                ) && (
                                  <small
                                    className="weekly-schedule-field-error"
                                    role="alert"
                                  >
                                    {getScheduleFieldError(
                                      index,
                                      "duration_minutes"
                                    )}
                                  </small>
                                )}
                              </label>

                              <label className="weekly-schedule-field weekly-schedule-field--wide">
                                <span>Optional notes</span>
                                <textarea
                                  rows="2"
                                  maxLength="500"
                                  aria-invalid={Boolean(
                                    getScheduleFieldError(index, "notes")
                                  )}
                                  value={entry.notes || ""}
                                  disabled={scheduleInteractionDisabled}
                                  onChange={(event) =>
                                    updateScheduleEntry(
                                      index,
                                      "notes",
                                      event.target.value
                                    )
                                  }
                                />
                                {getScheduleFieldError(index, "notes") && (
                                  <small
                                    className="weekly-schedule-field-error"
                                    role="alert"
                                  >
                                    {getScheduleFieldError(index, "notes")}
                                  </small>
                                )}
                              </label>

                              <button
                                type="button"
                                className="weekly-schedule-remove"
                                disabled={scheduleInteractionDisabled}
                                onClick={() => removeScheduleEntry(index)}
                              >
                                Delete
                              </button>
                            </>
                          ) : (
                            <>
                              <div className="weekly-schedule-summary">
                                <div className="weekly-schedule-activity">
                                  <Icon size={17} aria-hidden="true" />
                                  <strong>{activityLabel}</strong>
                                </div>

                                {entry.scheduled_date ? (
                                  <span>
                                    {formatScheduledDate(entry.scheduled_date)}
                                    {" · "}
                                    {formatTime(
                                      entry.start_time,
                                      entry.time_zone
                                    )}
                                    –{formatTime(
                                      entry.end_time,
                                      entry.time_zone
                                    )}
                                    {" · "}
                                    {entry.duration_minutes} minutes
                                  </span>
                                ) : (
                                  <span>
                                    {formatScheduleHour(entry.start_hour)}
                                    –{formatScheduleHour(entry.end_hour)}
                                    {" · "}
                                    {entry.duration_minutes} minutes
                                  </span>
                                )}

                                {entry.notes && (
                                  <small className="weekly-schedule-notes">
                                    {entry.notes}
                                  </small>
                                )}
                              </div>

                              <div className="weekly-schedule-item-actions">
                                <button
                                  type="button"
                                  className="weekly-schedule-icon-action"
                                  disabled={scheduleInteractionDisabled}
                                  onClick={() => startEditingSchedule(index)}
                                  aria-label={`Edit ${activityLabel} on ${day}`}
                                  title="Edit activity"
                                >
                                  <Pencil size={15} aria-hidden="true" />
                                </button>

                                <button
                                  type="button"
                                  className="weekly-schedule-icon-action weekly-schedule-delete"
                                  disabled={scheduleInteractionDisabled}
                                  onClick={() =>
                                    void removeSavedScheduleEntry(entry.id)
                                  }
                                  aria-label={`Delete ${activityLabel} on ${day}`}
                                  title="Delete activity"
                                >
                                  <Trash2 size={15} aria-hidden="true" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>

                        {!isEditingSchedule && warning && (
                          <p
                            className="weekly-schedule-warning"
                            role="status"
                          >
                            {warning}
                          </p>
                        )}
                      </div>
                    );
                  })
                )}
              </section>
            );
          })}
        </div>

        <div className="weekly-schedule-actions">
          {isEditingSchedule ? (
            <>
              <button
                type="button"
                className="btn-secondary"
                disabled={
                  scheduleInteractionDisabled || schedule.length >= 21
                }
                onClick={() => addScheduleEntry("monday")}
              >
                Add activity
              </button>

              <button
                type="button"
                className="btn-secondary"
                disabled={scheduleInteractionDisabled}
                onClick={cancelEditingSchedule}
              >
                Cancel changes
              </button>

              <button
                type="button"
                className="refresh-button"
                disabled={savingPreferences}
                onClick={() => {
                  void saveSchedule();
                }}
              >
                {savingPreferences ? "Saving schedule…" : "Save schedule"}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn-secondary"
              disabled={scheduleInteractionDisabled}
              onClick={() => startEditingSchedule()}
            >
              Edit schedule
            </button>
          )}
        </div>

        {scheduleError && (
          <p className="error-message" role="alert">
            {scheduleError}
          </p>
        )}

        {scheduleMessage && (
          <p className="planner-note" role="status">
            {scheduleMessage}
          </p>
        )}

        {isEditingSchedule && schedule.length === 0 && (
          <p className="planner-note" role="status">
            Your schedule is empty. Add an activity before saving, or save
            the empty schedule to clear all planned activities.
          </p>
        )}

        {/* Centered Add Activity modal */}
        {isAddActivityModalOpen && (
          <div
            className="activity-modal-overlay"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                setIsAddActivityModalOpen(false);
                setNewActivityError("");
              }
            }}
          >
            <div
              className="activity-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="add-activity-title"
            >
              <div className="activity-modal-header">
                <div>
                  <h2 id="add-activity-title">Add New Activity</h2>
                  <p>
                    Plan an activity for your weekly schedule.
                  </p>
                </div>

                <button
                  type="button"
                  className="activity-modal-close"
                  aria-label="Close"
                  onClick={() => {
                    setIsAddActivityModalOpen(false);
                    setNewActivityError("");
                  }}
                >
                  <X size={19} />
                </button>
              </div>

              <div className="activity-modal-fields">
                <label className="weekly-schedule-field">
                  <span>Day</span>
                  <select
                    value={newActivityDraft.day}
                    onChange={(event) =>
                      setNewActivityDraft((previous) => ({
                        ...previous,
                        day: event.target.value,
                      }))
                    }
                  >
                    {WEEKDAYS.map((day) => (
                      <option value={day} key={day}>
                        {day.charAt(0).toUpperCase() + day.slice(1)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="weekly-schedule-field">
                  <span>Activity</span>
                  <select
                    value={newActivityDraft.activity}
                    onChange={(event) =>
                      setNewActivityDraft((previous) => ({
                        ...previous,
                        activity: event.target.value,
                        custom_activity_name: "",
                      }))
                    }
                  >
                    {Object.entries(ACTIVITY_LABELS).map(
                      ([value, label]) => (
                        <option value={value} key={value}>
                          {label}
                        </option>
                      )
                    )}
                    <option value={CUSTOM_ACTIVITY}>
                      Custom Activity
                    </option>
                  </select>
                </label>

                {newActivityDraft.activity === CUSTOM_ACTIVITY && (
                  <label className="weekly-schedule-field">
                    <span>Activity name</span>
                    <input
                      type="text"
                      maxLength="80"
                      placeholder="e.g. Gardening"
                      value={newActivityDraft.custom_activity_name}
                      onChange={(event) =>
                        setNewActivityDraft((previous) => ({
                          ...previous,
                          custom_activity_name: event.target.value,
                        }))
                      }
                    />
                  </label>
                )}

                <div className="activity-modal-time-grid">
                  <label className="weekly-schedule-field">
                    <span>Start time</span>
                    <select
                      value={newActivityDraft.start_hour}
                      onChange={(event) =>
                        setNewActivityDraft((previous) => ({
                          ...previous,
                          start_hour: event.target.value,
                        }))
                      }
                    >
                      {Array.from({ length: 24 }, (_, hour) => (
                        <option value={hour} key={hour}>
                          {formatScheduleHour(hour)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="weekly-schedule-field">
                    <span>Preferred window ends</span>
                    <select
                      value={newActivityDraft.end_hour}
                      onChange={(event) =>
                        setNewActivityDraft((previous) => ({
                          ...previous,
                          end_hour: event.target.value,
                        }))
                      }
                    >
                      {Array.from(
                        { length: 24 },
                        (_, hour) => hour + 1
                      ).map((hour) => (
                        <option value={hour} key={hour}>
                          {formatScheduleHour(hour)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="weekly-schedule-field">
                  <span>Duration (minutes)</span>
                  <select
                    value={
                      COMMON_SCHEDULE_DURATIONS.includes(
                        Number(newActivityDraft.duration_minutes)
                      )
                        ? String(newActivityDraft.duration_minutes)
                        : "custom"
                    }
                    onChange={(event) =>
                      setNewActivityDraft((previous) => ({
                        ...previous,
                        duration_minutes:
                          event.target.value === "custom"
                            ? ""
                            : event.target.value,
                      }))
                    }
                  >
                    {COMMON_SCHEDULE_DURATIONS.map((duration) => (
                      <option value={duration} key={duration}>
                        {duration} minutes
                      </option>
                    ))}
                    <option value="custom">Custom duration…</option>
                  </select>

                  {!COMMON_SCHEDULE_DURATIONS.includes(
                    Number(newActivityDraft.duration_minutes)
                  ) && (
                    <input
                      type="number"
                      min="1"
                      max="360"
                      step="1"
                      aria-label="Custom duration in minutes"
                      placeholder="Enter duration"
                      value={newActivityDraft.duration_minutes}
                      onChange={(event) =>
                        setNewActivityDraft((previous) => ({
                          ...previous,
                          duration_minutes: event.target.value,
                        }))
                      }
                    />
                  )}
                </label>

                <label className="weekly-schedule-field">
                  <span>Optional notes</span>
                  <textarea
                    rows="3"
                    maxLength="500"
                    placeholder="Add any notes about this activity..."
                    value={newActivityDraft.notes}
                    onChange={(event) =>
                      setNewActivityDraft((previous) => ({
                        ...previous,
                        notes: event.target.value,
                      }))
                    }
                  />
                </label>
              </div>

              {newActivityError && (
                <p className="error-message" role="alert">
                  {newActivityError}
                </p>
              )}

              <div className="activity-modal-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setIsAddActivityModalOpen(false);
                    setNewActivityError("");
                  }}
                >
                  Cancel
                </button>

                <button
                  type="button"
                  className="refresh-button"
                  onClick={saveNewActivity}
                >
                  Save Activity
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="weekly-recommendations">
        <div className="weekly-recommendations-heading">
          <div>
            <h2>Recommended Time Slots</h2>
            <p>
              Date-specific suggestions for saved activities. Past time windows
              are never recommended.
            </p>
          </div>
        </div>

        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}

        {healthProfileLoading && (
          <p className="planner-note" role="status">
            Loading your health profile for personalized recommendations…
          </p>
        )}

        {scheduleDataLoading && (
          <p className="planner-note" role="status">
            Loading your saved schedule…
          </p>
        )}

        {scheduleUnavailable && (
          <p className="error-message" role="alert">
            {activityPreferencesError} Recommendations are unavailable until
            your saved schedule can be loaded.
          </p>
        )}

        {!scheduleDataLoading && !scheduleUnavailable && (
          <div className="planner-weekday-grid">
            {recommendedSlots.map((dateGroup) => (
              <section
                className="planner-weekday-card"
                key={dateGroup.dateKey}
                aria-label={`${dateGroup.day}, ${dateGroup.dateLabel}`}
              >
                <header className="planner-weekday-heading">
                  <div>
                    <h3>
                      {dateGroup.day.charAt(0).toUpperCase() +
                        dateGroup.day.slice(1)}
                    </h3>
                    <span>{dateGroup.dateLabel}</span>
                  </div>

                  <span
                    className={`planner-weekday-period planner-weekday-period--${dateGroup.period}`}
                  >
                    {dateGroup.period === "today"
                      ? "Today"
                      : dateGroup.period === "past"
                        ? "Past"
                        : "Upcoming"}
                  </span>
                </header>

                {dateGroup.status === "no_activity" ? (
                  <p className="planner-weekday-message">
                    No activity scheduled.
                  </p>
                ) : (
                  <div className="planner-weekday-activities">
                    {dateGroup.activities.map((activity, activityIndex) => (
                      <article
                        className="planner-weekday-activity"
                        key={`${dateGroup.dateKey}-${activity.entry._draftId || activityIndex}`}
                      >
                        <div className="planner-weekday-activity-heading">
                          <h4>{activity.activityName}</h4>
                          <span>{activity.durationMinutes} min</span>
                        </div>

                        {activity.status === "recommended" ? (
                          <div className="planner-weekday-slots">
                            {activity.slots.map((slot, slotIndex) => (
                              <div
                                className="planner-weekday-slot"
                                key={`${slot.start}-${slotIndex}`}
                              >
                                <span className="planner-weekday-slot-label">
                                  {slotIndex === 0
                                    ? "Best available window"
                                    : `Option ${slotIndex + 1}`}
                                </span>

                                <p className="planner-card-time">
                                  {formatTime(slot.start, slot.timeZone)}–
                                  {formatTime(slot.end, slot.timeZone)}
                                </p>

                                <p className="planner-weekday-aqi">
                                  Predicted AQI{" "}
                                  <strong>
                                    {slot.maximumAQI.toFixed(1)}
                                  </strong>
                                  {" · "}
                                  {getAQICategory(slot.maximumAQI)}
                                </p>

                                <p className="planner-weekday-aqi">
                                  Average AQI{" "}
                                  <strong>
                                    {slot.averageAQI.toFixed(1)}
                                  </strong>
                                  {" · "}Planning boundary ≤ {slot.threshold}
                                </p>

                                <p className="planner-card-guidance">
                                  {getPersonalizedGuidance(slot)}
                                </p>

                                {isSlotAlreadyScheduled(schedule, slot) && (
                                  <span
                                    className="planner-card-already-scheduled"
                                    role="status"
                                  >
                                    <Check size={15} aria-hidden="true" />
                                    Already in Schedule
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p
                            className="planner-weekday-message"
                            role="status"
                          >
                            {activity.status === "past"
                              ? "This day has passed. Past time slots are not recommended."
                              : activity.status === "forecast_loading"
                                ? "Loading the forecast for this date…"
                                : activity.status === "forecast_unavailable"
                                  ? `Forecast unavailable for ${dateGroup.dateLabel}. No fallback or estimated forecast is used.`
                                  : activity.status === "unclassified"
                                    ? "No AQI threshold is inferred for this custom activity. Consider its exertion, duration, indoor or outdoor setting, and your personal health needs; share those details for more specific general guidance."
                                    : activity.status === "indoor_not_assessed"
                                      ? "Outdoor AQI cannot assess indoor air quality, so no outdoor-AQI time window is assigned."
                                      : activity.status === "threshold_loading"
                                        ? "Loading your personalized activity planning boundary…"
                                        : activity.status === "threshold_unavailable"
                                          ? "A personalized planning boundary is unavailable, so no time is recommended."
                                          : activity.status === "already_scheduled"
                                            ? "This date-specific activity is already saved in your schedule."
                                            : getNoSlotReason(activity.reason)}
                          </p>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>
            ))}
          </div>
        )}

        <p className="planner-note">
          Planning boundaries use AQI category breakpoints, not medical safety
          cutoffs. Forecasts do not include hourly pollutant concentrations or
          estimate inhaled exposure.
        </p>
      </div>
    </section>
  );
}

export default SmartActivityPlanner;
