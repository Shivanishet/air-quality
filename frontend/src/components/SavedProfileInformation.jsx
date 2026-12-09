
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  HeartPulse,
  Home,
  MapPin,
  Trash2,
  UserRound,
} from "lucide-react";
import { useAuth } from "../contexts/useAuth";
import { useUserPreferences } from "../contexts/user-preferences-context";

const PERSONAL_CLEAR_FIELDS = [
  "gender",
  "gender_description",
  "preferred_language",
  "preferred_language_other",
];

const HEALTH_CLEAR_FIELDS = [
  "health_conditions",
  "respiratory_conditions",
  "respiratory_sensitivity",
  "other_respiratory_sensitivity",
  "other_health_conditions",
  "sensitivities",
  "other_sensitivities",
  "symptoms",
  "other_symptoms",
  "symptom_frequency",
  "symptom_severity",
  "symptom_triggers",
  "symptom_context",
  "reaction_aqi",
  "previous_reactions",
];

const MEDICATION_CLEAR_FIELDS = [
  "medications",
  "health_precautions",
  "activity_restrictions",
];

const INDOOR_CLEAR_FIELDS = ["environment", "protection"];

const CONDITION_LABELS = {
  respiratory: "Respiratory",
  skin: "Skin",
  eye_nose_throat: "Eye, nose and throat",
  cardiovascular: "Heart and circulatory",
  other: "Other",
};

const FIELD_LABELS = {
  account_name: "Account name",
  account_email: "Registered email",
  account_email_verified: "Email verification",
  full_name: "Profile full name",
  exact_age: "Exact age",
  age_group: "Age group",
  gender: "Gender",
  gender_description: "Additional gender description",
  preferred_language: "Preferred language",
  preferred_language_other: "Other preferred language",
  main_location: "Main location",
  health_conditions: "Medical conditions",
  respiratory_conditions: "Respiratory conditions (legacy)",
  respiratory_sensitivity: "Respiratory sensitivity",
  other_respiratory_sensitivity: "Other respiratory sensitivity",
  other_health_conditions: "Other health conditions",
  sensitivities: "Allergies and sensitivities",
  other_sensitivities: "Other allergies or sensitivities",
  symptoms: "Symptoms or reactions",
  other_symptoms: "Other symptoms",
  symptom_frequency: "Symptom frequency",
  symptom_severity: "Symptom severity",
  symptom_triggers: "Triggers noticed",
  symptom_context: "Where symptoms are noticed",
  reaction_aqi: "AQI during reaction",
  previous_reactions: "Previous reactions",
  medications: "Medications",
  health_precautions: "Clinician-advised precautions",
  activity_restrictions: "Activity restrictions",
  occupation: "Work environment",
  occupation_title: "Occupation or daily role",
  activity_level: "Usual activity level",
  outdoor_activities: "Outdoor activities",
  outdoor_exposure_minutes: "Outdoor exercise and activity",
  exposure_hours: "Total time outdoors",
  usual_wake_time: "Usual wake-up time",
  usual_sleep_time: "Usual sleep time",
  exercise_times: "Preferred exercise times",
  commute_type: "Commute method",
  commute_minutes: "Commute duration",
  commute_times: "Usual commute times",
  locations: "Saved places",
  type: "Place type",
  name: "Name",
  country: "Country",
  admin1: "Region",
  latitude: "Latitude",
  longitude: "Longitude",
  timezone: "Time zone",
  environment: "Indoor environment",
  ventilation: "Home ventilation",
  windows: "Window habits",
  air_conditioning: "Air conditioning",
  air_conditioning_usage: "Air-conditioning use",
  work_environment: "Work or study environment",
  protection: "Protection and equipment",
  n95_usage: "N95 mask use",
  air_purifier: "Air purifier",
  kitchen_exhaust: "Kitchen exhaust",
  other_equipment: "Other equipment",
  family_profiles: "Household members",
  relationship: "Relationship",
  preferences: "Guidance preferences",
  alert_frequency: "Personal alert frequency",
  explanation_style: "Explanation style",
  recommendation_preferences: "Useful recommendations",
  preferred_exercise_times: "Preferred exercise times",
  activity_preferences: "Activity preferences",
  schedule: "Weekly schedule",
  day: "Day",
  activity: "Activity",
  start_hour: "Start time",
  end_hour: "End time",
  duration: "Duration",
  duration_minutes: "Duration",
  indoor_hours: "Hours indoors",
  cooking: "Cooking",
  fuels: "Cooking fuels",
  frequency: "Frequency",
  visible_smoke: "Visible smoke",
  smoke_spreads: "Smoke spreads through the home",
  discomfort: "Cooking-related discomfort",
  kitchen_chimney: "Kitchen chimney",
  exhaust_fan: "Exhaust fan",
  ventilation_practice: "Ventilation practice",
  sources: "Indoor pollution sources",
  other_sources: "Other indoor sources",
  other_protection: "Other protection",
  category: "Category",
  start_time: "Start time",
  end_time: "End time",
  room: "Room",
  notes: "Notes",
  id: "Identifier",
  source: "Location source",
  alerts_enabled: "In-app notifications",
  browser_alerts_enabled: "Browser notifications",
  email_alerts_enabled: "Email notifications",
  email_alert_preferences: "Saved alert thresholds",
  email_alert_location: "Email alert location",
  monitoring_location: "Alert monitoring location",
  email_alert_status: "Email alert status",
  email_delivery_configured: "Email provider configuration",
  email_delivery_status: "Last email provider status",
  updated_at: "Updated",
  aqi: "AQI alerts",
  pollutants: "Pollutant alerts",
  pm2_5: "PM2.5",
  pm10: "PM10",
  carbon_monoxide: "Carbon monoxide",
  nitrogen_dioxide: "Nitrogen dioxide",
  sulphur_dioxide: "Sulphur dioxide",
  ozone: "Ozone",
  enabled: "Enabled",
  threshold: "Threshold",
};

const VALUE_LABELS = {
  under_18: "Under 18",
  "18_60": "18-60",
  above_60: "Above 60",
  non_binary: "Non-binary",
  prefer_not_to_say: "Prefer not to say",
  no_preference: "No preference",
  not_sure: "Not sure",
  unknown: "Not sure",
  none: "None reported",
  n95_usage: "N95 mask use",
  public_transport: "Public transport",
  outdoor_work: "Outdoor work",
  eye_nose_throat: "Eye, nose and throat",
  pm2_5: "PM2.5",
  pm10: "PM10",
  sent: "Accepted by provider",
  sending: "Sending",
  failed: "Not accepted",
};

const LANGUAGE_LABELS = {
  en: "English",
  hi: "Hindi",
  kn: "Kannada",
  ta: "Tamil",
  te: "Telugu",
  ml: "Malayalam",
  bn: "Bengali",
  mr: "Marathi",
  other: "Other",
};

const MINUTES_FIELDS = new Set([
  "duration_minutes",
  "outdoor_exposure_minutes",
  "commute_minutes",
]);

const HOUR_FIELDS = new Set(["exposure_hours", "indoor_hours"]);

const POLLUTANT_FIELDS = new Set([
  "pm2_5",
  "pm10",
  "carbon_monoxide",
  "nitrogen_dioxide",
  "sulphur_dioxide",
  "ozone",
]);

const ENUM_FIELDS = new Set([
  "age_group",
  "gender",
  "preferred_language",
  "respiratory",
  "skin",
  "eye_nose_throat",
  "cardiovascular",
  "other",
  "relationship",
  "respiratory_sensitivity",
  "symptom_frequency",
  "symptom_severity",
  "symptom_context",
  "occupation",
  "activity_level",
  "outdoor_activities",
  "exercise_times",
  "commute_type",
  "type",
  "ventilation",
  "windows",
  "air_conditioning",
  "work_environment",
  "n95_usage",
  "air_purifier",
  "kitchen_exhaust",
  "alert_frequency",
  "explanation_style",
  "recommendation_preferences",
  "preferred_exercise_times",
  "day",
  "activity",
  "category",
  "fuels",
  "frequency",
  "visible_smoke",
  "smoke_spreads",
  "discomfort",
  "kitchen_chimney",
  "exhaust_fan",
  "air_conditioning_usage",
  "ventilation_practice",
  "sources",
  "source",
  "enabled",
  "status",
  "email_alert_status",
  "email_delivery_status",
]);

function hasSavedValue(value) {
  if (typeof value === "string") return value.trim().length > 0;

  if (Array.isArray(value)) {
    return value.some(hasSavedValue);
  }

  if (value && typeof value === "object") {
    return Object.entries(value).some(
      ([key, item]) =>
        key !== "id" &&
        key !== "error_type" &&
        hasSavedValue(item)
    );
  }

  return value !== null && value !== undefined;
}

function humanize(value) {
  if (Object.prototype.hasOwnProperty.call(VALUE_LABELS, value)) {
    return VALUE_LABELS[value];
  }

  if (Object.prototype.hasOwnProperty.call(LANGUAGE_LABELS, value)) {
    return LANGUAGE_LABELS[value];
  }

  if (value === "yes") return "Yes";
  if (value === "no") return "No";
  if (value === "sometimes") return "Sometimes";
  if (value === "daily") return "Daily";
  if (value === "never") return "Never";

  return String(value)
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function labelFor(field) {
  if (CONDITION_LABELS[field]) return CONDITION_LABELS[field];
  return FIELD_LABELS[field] || humanize(field);
}

function formatTime(hour) {
  if (!Number.isFinite(hour)) return humanize(hour);
  if (hour === 24) return "24:00";

  return `${String(hour).padStart(2, "0")}:00`;
}

function formatDateTime(value) {
  const date = new Date(value);

  return Number.isFinite(date.getTime())
    ? date.toLocaleString()
    : String(value);
}

function formatScalar(value, field) {
  if (field === "account_email_verified") {
    return value ? "Verified" : "Not verified";
  }

  if (field === "email_delivery_configured") {
    return value ? "Configured" : "Not configured";
  }

  if (typeof value === "boolean") {
    return value ? "On" : "Off";
  }

  if (typeof value === "number") {
    if (field === "exact_age") return `${value} years`;
    if (MINUTES_FIELDS.has(field)) return `${value} minutes`;
    if (HOUR_FIELDS.has(field)) return `${value} hours per day`;
    if (field === "reaction_aqi") return `AQI ${value}`;

    if (field === "latitude" || field === "longitude") {
      return value.toFixed(6);
    }

    if (field === "start_hour" || field === "end_hour") {
      return formatTime(value);
    }

    return String(value);
  }

  if (field === "start_time" || field === "end_time") {
    return formatDateTime(value);
  }

  if (field === "updated_at") return formatDateTime(value);

  if (field === "preferred_language") {
    return LANGUAGE_LABELS[value] || humanize(value);
  }

  return ENUM_FIELDS.has(field) ? humanize(value) : String(value);
}

function renderSavedValue(value, field) {
  if (!hasSavedValue(value)) return "Not provided";

  if (Array.isArray(value)) {
    if (value.every((item) => typeof item !== "object" || item === null)) {
      return (
        <ul className="saved-profile-inline-list">
          {value.map((item, index) => (
            <li key={`${field}-${String(item)}-${index}`}>
              {formatScalar(item, field)}
            </li>
          ))}
        </ul>
      );
    }

    return (
      <ul className="saved-profile-nested-list">
        {value.map((item, index) => (
          <li key={item?.id || `${field}-${index}`}>
            {renderSavedValue(item, field)}
          </li>
        ))}
      </ul>
    );
  }

  if (value && typeof value === "object") {
    const entries = Object.entries(value).filter(
      ([key, item]) =>
        key !== "id" &&
        key !== "error_type" &&
        hasSavedValue(item)
    );

    if (!entries.length) return "Not provided";

    return (
      <dl className="saved-profile-object">
        {entries.map(([key, item]) => (
          <div className="saved-profile-object-row" key={key}>
            <dt className="saved-profile-object-label">
              {labelFor(key)}
            </dt>

            <dd className="saved-profile-object-value">
              {key === "threshold" && POLLUTANT_FIELDS.has(field) ? (
                <span className="saved-profile-measurement">
                  {formatScalar(item, key)}
                  {"\u00a0\u00b5g/m\u00b3"}
                </span>
              ) : (
                renderSavedValue(item, key)
              )}
            </dd>
          </div>
        ))}
      </dl>
    );
  }

  return formatScalar(value, field);
}

function profileRows(profile, fields) {
  return fields.map(([field, label]) => ({
    field,
    label: label || labelFor(field),
    value: profile?.[field],
  }));
}

function SummaryCard({
  title,
  icon: Icon,
  className = "",
  rows = [],
  editTo,
  onEdit,
  editLabel = "Edit",
  clearLabel,
  onClear,
  clearAvailable,
  disabled = false,
  note,
  error,
  emptyMessage = "No information saved.",
  children,
}) {
  const visibleRows = rows.filter((row) => hasSavedValue(row.value));
  const hasContent = visibleRows.length > 0 || Boolean(children);

  return (
    <article
      className={[
        "profile-summary-card",
        className,
        !hasContent ? "profile-summary-card-empty" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="profile-summary-card-header">
        <div className="profile-summary-card-title">
          <span className="profile-summary-icon">
            <Icon size={16} aria-hidden="true" />
          </span>

          <h3>{title}</h3>
        </div>

        <div className="profile-summary-card-actions">
          {editTo ? (
            <Link
              className="profile-summary-edit"
              to={editTo}
              aria-label={`Edit ${title}`}
            >
              {editLabel}
            </Link>
          ) : onEdit ? (
            <button
              type="button"
              className="profile-summary-edit"
              onClick={onEdit}
              aria-label={`Edit ${title}`}
            >
              {editLabel}
            </button>
          ) : null}

          {clearLabel && onClear && hasContent && clearAvailable !== false && (
            <button
              type="button"
              className="profile-summary-edit profile-summary-clear"
              onClick={onClear}
              disabled={disabled}
              aria-label={`${clearLabel} in ${title}`}
            >
              <Trash2 size={13} aria-hidden="true" />
              {clearLabel}
            </button>
          )}
        </div>
      </div>

      {note && <p className="profile-summary-note">{note}</p>}

      {error && (
        <p className="profile-summary-error" role="alert">
          {error}
        </p>
      )}

      {visibleRows.length > 0 && (
        <dl className="profile-summary-card-content">
          {visibleRows.map(({ field, label, value, render }) => (
            <div key={field}>
              <dt>{label}</dt>
              <dd>
                {render
                  ? render(value)
                  : renderSavedValue(value, field)}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {children}

      {!hasContent && !error && (
        <p className="profile-summary-empty">
          <span
            className="profile-summary-empty-dot"
            aria-hidden="true"
          />
          {emptyMessage}
        </p>
      )}
    </article>
  );
}

export default function SavedProfileInformation({
  profile = {},
  onEditProfileSection,
  onClearProfileFields,
  profileSaving = false,
}) {
  const { user } = useAuth();

  const {
    airQualityLocation,
    airQualityLocationError,
    airQualityLocationLoading,
    emailVerified,
    profileCompletion,
    profileCompletionError,
    resetAirQualityLocation,
  } = useUserPreferences();

  const [busyAction, setBusyAction] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");

  const createClearSectionHandler = ({
    key,
    label,
    kind,
    fields,
  }) => async () => {
    if (busyAction || profileSaving) return;

    const confirmation =
      key === "personal"
        ? "Clear optional personal details? Your full name, exact age and main location will be kept."
        : `Clear saved ${label.toLowerCase()} information? This cannot be undone.`;

    if (!window.confirm(confirmation)) return;

    setBusyAction(key);
    setActionError("");
    setActionMessage("");

    try {
      if (kind === "profile") {
        await onClearProfileFields(fields);
      } else if (kind === "air-quality-location") {
        await resetAirQualityLocation();
      }

      setActionMessage(
        key === "personal"
          ? "Optional personal details were cleared."
          : `${label} information was cleared.`
      );
    } catch (error) {
      console.error(
        `Could not clear saved ${label.toLowerCase()} information:`,
        error
      );

      setActionError(
        error.response?.data?.error ||
          error.message ||
          `Could not clear ${label.toLowerCase()} information.`
      );
    } finally {
      setBusyAction("");
    }
  };

  const clearProfile = (key, label, fields) =>
    createClearSectionHandler({
      key,
      label,
      kind: "profile",
      fields,
    });

  return (
    <section
      className="profile-saved-summary"
      id="saved-profile-information"
      aria-labelledby="saved-profile-information-title"
    >
      <div className="profile-summary-heading">
        <h2 id="saved-profile-information-title">
          Saved Profile Information
        </h2>

        <p>
          Values below are loaded from your authenticated account. Empty
          fields are not filled with defaults.
        </p>
      </div>

      <div className="profile-summary-completion" role="status">
        <span
          className={
            profileCompletion
              ? profileCompletion.essential_complete
                ? "profile-summary-completion-required is-complete"
                : "profile-summary-completion-required is-incomplete"
              : "profile-summary-completion-required"
          }
        >
          Required information:{" "}
          {profileCompletion
            ? profileCompletion.essential_complete
              ? "Complete"
              : "Incomplete"
            : profileCompletionError
              ? "Unavailable"
              : "Loading"}
        </span>

        {profileCompletion?.essential_missing?.length > 0 && (
          <span>
            Missing required details:{" "}
            {profileCompletion.essential_missing.join(", ")}
          </span>
        )}

        {profileCompletion && (
          <span>
            Optional profile fields:{" "}
            {profileCompletion.optional_fields_completed}/
            {profileCompletion.optional_fields_total} saved (
            {profileCompletion.optional_completion_percent}%)
          </span>
        )}

        {profileCompletionError && (
          <span
            className="profile-summary-completion-error"
            role="alert"
          >
            {profileCompletionError}
          </span>
        )}
      </div>

      {(actionError || actionMessage) && (
        <p
          className={
            actionError
              ? "profile-summary-error"
              : "profile-saved-message"
          }
          role={actionError ? "alert" : "status"}
        >
          {actionError || actionMessage}
        </p>
      )}

      <div className="profile-summary-grid">
        {/* 01. Personal Information – full width */}
        <SummaryCard
          title="Personal Information"
          icon={UserRound}
          className="profile-summary-card--personal"
          rows={[
            {
              field: "account_name",
              label: "Account name",
              value: user?.name,
            },
            {
              field: "account_email",
              label: "Registered email",
              value: user?.email,
            },
            {
              field: "account_email_verified",
              label: "Email verification",
              value: user?.email ? emailVerified : null,
            },
            ...profileRows(profile, [
              ["full_name"],
              ["exact_age"],
              ["age_group"],
              ["gender"],
              ["gender_description"],
              ["preferred_language"],
              ["preferred_language_other"],
            ]),
          ]}
          editLabel="Edit"
          onEdit={() => onEditProfileSection("personal")}
          note="Account name and email are read-only here; profile details open in the Personal Information tab."
          clearLabel="Clear optional"
          onClear={clearProfile(
            "personal",
            "personal",
            PERSONAL_CLEAR_FIELDS
          )}
          clearAvailable={PERSONAL_CLEAR_FIELDS.some((field) =>
            hasSavedValue(profile[field])
          )}
          disabled={Boolean(busyAction) || profileSaving}
        >
          {hasSavedValue(profile.main_location) && (
            <div className="profile-personal-location">
              <h4>Main Location</h4>
              {renderSavedValue(profile.main_location, "main_location")}
            </div>
          )}
        </SummaryCard>

        {/* 02. Health Background */}
        <SummaryCard
          title="Health Background"
          icon={HeartPulse}
          className="profile-summary-card--health"
          rows={profileRows(profile, [
            ["health_conditions"],
            ["respiratory_conditions"],
            ["respiratory_sensitivity"],
            ["other_respiratory_sensitivity"],
            ["other_health_conditions"],
            ["sensitivities"],
            ["other_sensitivities"],
            ["symptoms"],
            ["other_symptoms"],
            ["symptom_frequency"],
            ["symptom_severity"],
            ["symptom_triggers"],
            ["symptom_context"],
            ["reaction_aqi"],
            ["previous_reactions"],
            ["medications"],
            ["health_precautions"],
            ["activity_restrictions"],
            ["family_profiles"],
          ])}
          editLabel="Edit"
          onEdit={() => onEditProfileSection("health")}
          clearLabel="Clear"
          onClear={clearProfile("health", "health background", [
            ...HEALTH_CLEAR_FIELDS,
            ...MEDICATION_CLEAR_FIELDS,
            "family_profiles",
          ])}
          clearAvailable={[
            ...HEALTH_CLEAR_FIELDS,
            ...MEDICATION_CLEAR_FIELDS,
            "family_profiles",
          ].some((field) => hasSavedValue(profile[field]))}
          disabled={Boolean(busyAction) || profileSaving}
        />

        {/* 03. Lifestyle & Routine */}
        <SummaryCard
          title="Lifestyle & Routine"
          icon={Activity}
          className="profile-summary-card--lifestyle"
          rows={profileRows(profile, [
            ["occupation"],
            ["occupation_title"],
            ["activity_level"],
            ["outdoor_activities"],
            ["exercise_times"],
            ["usual_wake_time"],
            ["usual_sleep_time"],
            ["outdoor_exposure_minutes"],
            ["exposure_hours"],
            ["commute_type"],
            ["commute_minutes"],
            ["commute_times"],
          ])}
          editLabel="Edit"
          onEdit={() => onEditProfileSection("routine")}
          clearLabel="Clear"
          onClear={clearProfile("routine", "lifestyle and daily routine", [
            "occupation",
            "occupation_title",
            "activity_level",
            "outdoor_activities",
            "exercise_times",
            "usual_wake_time",
            "usual_sleep_time",
            "outdoor_exposure_minutes",
            "exposure_hours",
            "commute_type",
            "commute_minutes",
            "commute_times",
          ])}
          clearAvailable={[
            "occupation",
            "occupation_title",
            "activity_level",
            "outdoor_activities",
            "exercise_times",
            "usual_wake_time",
            "usual_sleep_time",
            "outdoor_exposure_minutes",
            "exposure_hours",
            "commute_type",
            "commute_minutes",
            "commute_times",
          ].some((field) => hasSavedValue(profile[field]))}
          disabled={Boolean(busyAction) || profileSaving}
        />

        {/* 04. Indoor Environment */}
        <SummaryCard
          title="Indoor Environment"
          icon={Home}
          className="profile-summary-card--environment"
          rows={profileRows(profile, [
            ["environment"],
            ["protection"],
          ])}
          editLabel="Edit"
          onEdit={() => onEditProfileSection("indoor")}
          clearLabel="Clear"
          onClear={clearProfile(
            "indoor",
            "indoor environment",
            INDOOR_CLEAR_FIELDS
          )}
          clearAvailable={INDOOR_CLEAR_FIELDS.some((field) =>
            hasSavedValue(profile[field])
          )}
          disabled={Boolean(busyAction) || profileSaving}
        />

        {/* 05. Saved AQI Monitoring Location */}
        <SummaryCard
          title="Saved AQI Monitoring Location"
          icon={MapPin}
          className="profile-summary-card--aqi-location"
          rows={[
            {
              field: "air_quality_location",
              label: "Saved monitoring location",
              value: airQualityLocation,
            },
          ]}
          onEdit={() =>
            window.dispatchEvent(
              new Event("aiguard:open-air-quality-location-picker")
            )
          }
          clearLabel="Clear"
          onClear={createClearSectionHandler({
            key: "air-quality-location",
            label: "saved AQI monitoring location",
            kind: "air-quality-location",
          })}
          clearAvailable={hasSavedValue(airQualityLocation)}
          disabled={Boolean(busyAction) || airQualityLocationLoading}
          emptyMessage={
            airQualityLocationLoading
              ? "Loading saved AQI location..."
              : airQualityLocationError
                ? "Could not load the saved AQI location."
                : "No saved AQI monitoring location."
          }
          note="This is the account location saved in MongoDB; a temporary browser or device selection is not shown here."
        />
      </div>
    </section>
  );
}
