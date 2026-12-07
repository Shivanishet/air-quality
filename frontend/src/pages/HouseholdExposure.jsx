import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Clock3,
  Edit3,
  Home,
  Lightbulb,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import LoadingState from "../components/ui/LoadingState";
import { useUserPreferences } from "../contexts/user-preferences-context";
import {
  createHouseholdActivity,
  deleteHouseholdActivity,
  getHouseholdActivities,
  getHouseholdInsights,
  updateHouseholdActivity,
} from "../services/api";
import {
  EMPTY_HOUSEHOLD_PROFILE,
  HOUSEHOLD_FREQUENCY_OPTIONS,
  HOUSEHOLD_FUEL_OPTIONS,
  HOUSEHOLD_SOURCE_OPTIONS,
  calculateHouseholdAssessment,
  getHouseholdOverviewSections,
} from "../utils/householdExposure";

const COOKING_FREQUENCIES = [
  ["multiple_daily", "Multiple times daily"],
  ["once_daily", "Once daily"],
  ["several_weekly", "Several times weekly"],
  ["weekly", "Weekly"],
  ["rarely", "Rarely"],
];
const YES_NO_OPTIONS = [
  ["yes", "Yes"],
  ["sometimes", "Sometimes"],
  ["no", "No"],
  ["not_sure", "Not sure"],
];
const VENTILATION_OPTIONS = [
  ["windows", "Windows"],
  ["natural", "Natural ventilation"],
  ["no_proper_ventilation", "No proper ventilation"],
];
const ENVIRONMENT_OPTIONS = {
  air_purifier: [["yes", "Available"], ["no", "Not available"], ["not_sure", "Not sure"]],
  kitchen_chimney: [["yes", "Available"], ["no", "Not available"], ["not_sure", "Not sure"]],
  exhaust_fan: [["yes", "Available"], ["no", "Not available"], ["not_sure", "Not sure"]],
  air_conditioning: [["yes", "Available"], ["no", "Not available"], ["not_sure", "Not sure"]],
  air_conditioning_usage: [
    ["daily", "Daily"],
    ["several_weekly", "Several days a week"],
    ["occasionally", "Occasionally"],
    ["rarely", "Rarely"],
    ["never", "Never"],
    ["not_sure", "Not sure"],
  ],
  windows: [
    ["usually_open", "Usually open"],
    ["usually_closed", "Usually closed"],
    ["varies", "Varies"],
    ["not_sure", "Not sure"],
  ],
  ventilation_practice: [
    ["often", "Often"],
    ["sometimes", "Sometimes"],
    ["rarely", "Rarely"],
    ["not_sure", "Not sure"],
  ],
};
const HOUSEHOLD_SOURCE_GROUPS = [
  {
    label: "Burning and smoke",
    options: ["mosquito_coil", "incense", "camphor", "tobacco_smoke", "candles"],
  },
  { label: "Cleaning and chemical products", options: ["cleaning_chemicals"] },
  {
    label: "Dust, dampness and mould",
    options: ["dust", "construction_dust", "mould"],
  },
  { label: "Pets and other sources", options: ["pet_dander", "other"] },
];
const HOUSEHOLD_NAV_ITEMS = [
  ["household-overview", "Overview"],
  ["household-environment", "Home Environment"],
  ["household-sources", "Indoor Pollution Sources"],
  ["household-cooking", "Kitchen Smoke And Cooking"],
  ["household-ventilation", "Ventilation And Air Circulation"],
  ["household-protection", "Protection And Equipment"],
  ["household-tracker", "Activity Log"],
  ["household-recommendations", "Personalized Home Recommendations"],
  ["household-history", "Activity History"],
  ["household-details", "Edit Details"],
];

function makeDraft(profile) {
  const environment = {
    ...EMPTY_HOUSEHOLD_PROFILE.environment,
    ...(profile?.environment || {}),
  };
  const savedVentilation = [...(profile?.cooking?.ventilation || [])];
  if (
    savedVentilation.includes("chimney") &&
    !environment.kitchen_chimney
  ) {
    environment.kitchen_chimney = "yes";
  }
  if (
    savedVentilation.includes("exhaust_fan") &&
    !environment.exhaust_fan
  ) {
    environment.exhaust_fan = "yes";
  }
  const ventilation = savedVentilation.filter(
    (item) => item !== "chimney" && item !== "exhaust_fan"
  );

  return {
    ...EMPTY_HOUSEHOLD_PROFILE,
    ...profile,
    cooking: {
      ...EMPTY_HOUSEHOLD_PROFILE.cooking,
      ...(profile?.cooking || {}),
      fuels: [...(profile?.cooking?.fuels || [])],
      ventilation,
    },
    sources: (profile?.sources || []).map((source) => ({ ...source })),
    environment,
  };
}

function toApiProfile(profile) {
  return {
    ...profile,
    cooking: {
      ...profile.cooking,
      frequency: profile.cooking.frequency || null,
      visible_smoke: profile.cooking.visible_smoke || null,
      smoke_spreads: profile.cooking.smoke_spreads || null,
      discomfort: profile.cooking.discomfort || null,
    },
    sources: profile.sources.map((source) => ({
      ...source,
      duration_minutes:
        source.duration_minutes === "" ? null : source.duration_minutes,
    })),
    environment: Object.fromEntries(
      Object.entries(profile.environment).map(([field, value]) => [
        field,
        value || null,
      ])
    ),
  };
}

function makeSectionProfile(savedProfile, draft, section) {
  const profile = makeDraft(savedProfile);

  if (section === "household-environment") {
    profile.indoor_hours = draft.indoor_hours;
  } else if (section === "household-sources") {
    profile.sources = draft.sources;
    profile.other_sources = draft.other_sources;
  } else if (section === "household-cooking") {
    profile.cooking = {
      ...profile.cooking,
      fuels: draft.cooking.fuels,
      duration_minutes: draft.cooking.duration_minutes,
      frequency: draft.cooking.frequency,
      visible_smoke: draft.cooking.visible_smoke,
      smoke_spreads: draft.cooking.smoke_spreads,
      discomfort: draft.cooking.discomfort,
    };
  } else if (section === "household-ventilation") {
    profile.cooking.ventilation = draft.cooking.ventilation;
    for (const field of [
      "windows",
      "ventilation_practice",
      "kitchen_chimney",
      "exhaust_fan",
      "air_conditioning",
      "air_conditioning_usage",
    ]) {
      profile.environment[field] = draft.environment[field];
    }
  } else if (section === "household-protection") {
    profile.environment.air_purifier = draft.environment.air_purifier;
    profile.other_protection = draft.other_protection;
  } else if (section === "household-details") {
    return makeDraft(draft);
  }

  return profile;
}

function getProtectionAnswer(householdValue, profileValue) {
  if (householdValue) return householdValue;
  return profileValue === "unknown" ? "not_sure" : profileValue || "";
}

function Field({ label, children, description }) {
  return (
    <label className="household-field">
      <span>{label}</span>
      {children}
      {description && <small className="household-field-help">{description}</small>}
    </label>
  );
}

function Select({ value, options, onChange, placeholder = "Choose an answer" }) {
  return (
    <select value={value || ""} onChange={(event) => onChange(event.target.value)}>
      <option value="">{placeholder}</option>
      {options.map(([option, label]) => (
        <option value={option} key={option}>{label}</option>
      ))}
    </select>
  );
}

function ChoiceList({ label, options, values, onChange, description }) {
  const toggle = (choice) => {
    if (choice === "no_proper_ventilation") {
      onChange(values.includes(choice) ? [] : [choice]);
      return;
    }
    const remaining = values.filter((value) => value !== "no_proper_ventilation");
    onChange(
      remaining.includes(choice)
        ? remaining.filter((value) => value !== choice)
        : [...remaining, choice]
    );
  };
  return (
    <fieldset className="household-choice-fieldset">
      <legend>{label}</legend>
      <div className="household-choice-grid">
        {options.map(([value, title]) => (
          <label key={value} className="household-choice">
            <input
              type="checkbox"
              checked={values.includes(value)}
              onChange={() => toggle(value)}
            />
            <span>{title}</span>
          </label>
        ))}
      </div>
      {description && <p className="household-choice-help">{description}</p>}
    </fieldset>
  );
}

function formatUpdatedAt(timestamp) {
  const date = new Date(timestamp);
  if (!timestamp || !Number.isFinite(date.getTime())) return "Not saved yet";
  return date.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatActivityTime(timestamp) {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return "Time unavailable";
  return date.toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  });
}

function HouseholdExposureForm({
  activeSection,
  householdProfile,
  householdUpdatedAt,
  healthProfile,
  insights,
  insightsLoading,
  insightsError,
  todayActivities,
  activitiesLoading,
  activityError,
  initialPersonalizedGuidance,
  saveHouseholdProfile,
  deleteHouseholdProfile,
  saveHealthProfile,
  refreshHouseholdInsights,
  onOpenDetails,
  onOpenSection,
}) {
  const [draft, setDraft] = useState(() => makeDraft(householdProfile));
  const [airPurifier, setAirPurifier] = useState(() =>
    getProtectionAnswer(
      householdProfile?.environment?.air_purifier,
      healthProfile?.protection?.air_purifier
    )
  );
  const [kitchenExhaust, setKitchenExhaust] = useState(() =>
    getProtectionAnswer(
      householdProfile?.environment?.exhaust_fan,
      healthProfile?.protection?.kitchen_exhaust
    )
  );
  const [n95Usage, setN95Usage] = useState(
    healthProfile?.protection?.n95_usage || ""
  );
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const saveInProgress = useRef(false);
  const savedAssessment = useMemo(
    () => calculateHouseholdAssessment(householdProfile),
    [householdProfile]
  );
  const overviewData = useMemo(
    () => getHouseholdOverviewSections(householdProfile, healthProfile),
    [healthProfile, householdProfile]
  );
  const overviewRecommendations = savedAssessment?.recommendations?.filter(
    (recommendation) =>
      recommendation !==
      "Keep observing household conditions and update these details if cooking, ventilation, or indoor sources change."
  ) || [];

  const updateDraft = (updater) => {
    setError("");
    setMessage("");
    setDraft(updater);
  };
  const changeCooking = (field, value) =>
    updateDraft((current) => ({
      ...current,
      cooking: { ...current.cooking, [field]: value },
    }));
  const changeEnvironment = (field, value) =>
    updateDraft((current) => ({
      ...current,
      environment: { ...current.environment, [field]: value },
    }));
  const save = async (event) => {
    event.preventDefault();
    if (
      ["household-sources", "household-details"].includes(activeSection) &&
      draft.sources.some((source) => !source.type || !source.frequency)
    ) {
      setError("Choose a source and its frequency for each added source.");
      return;
    }
    if (saveInProgress.current) return;
    saveInProgress.current = true;
    setSaving(true);
    setError("");
    setMessage("");
    const savedDraft = makeDraft(householdProfile);
    const sectionProfile = makeSectionProfile(
      savedDraft,
      draft,
      activeSection
    );
    try {
      await saveHouseholdProfile(toApiProfile(sectionProfile));
      if (
        ["household-protection", "household-details"].includes(activeSection)
      ) {
        const protection = { ...(healthProfile?.protection || {}) };
        if (airPurifier) {
          protection.air_purifier =
            airPurifier === "not_sure" ? "unknown" : airPurifier;
        } else {
          delete protection.air_purifier;
        }
        if (kitchenExhaust) {
          protection.kitchen_exhaust =
            kitchenExhaust === "not_sure" ? "unknown" : kitchenExhaust;
        } else {
          delete protection.kitchen_exhaust;
        }
        if (n95Usage) {
          protection.n95_usage = n95Usage;
        } else {
          delete protection.n95_usage;
        }
        try {
          await saveHealthProfile({ protection });
        } catch (requestError) {
          setError(
            requestError.response?.data?.error ||
              "Home details were saved, but mask use could not be saved."
          );
          return;
        }
      }
      setMessage("This section was saved to your account.");
      await refreshHouseholdInsights();
    } catch (requestError) {
      console.error("Could not save household exposure details:", requestError);
      setError(
        requestError.response?.data?.error ||
          requestError.message ||
          "Could not save household details. Please try again."
      );
    } finally {
      saveInProgress.current = false;
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!window.confirm("Delete all saved household exposure details?")) return;
    setDeleting(true);
    setError("");
    setMessage("");
    try {
      await deleteHouseholdProfile();
      setDraft(makeDraft(null));
      setAirPurifier(getProtectionAnswer(
        "",
        healthProfile?.protection?.air_purifier
      ));
      setKitchenExhaust(getProtectionAnswer(
        "",
        healthProfile?.protection?.kitchen_exhaust
      ));
      setMessage("Saved household details deleted.");
      await refreshHouseholdInsights();
    } catch (requestError) {
      console.error("Could not delete household exposure details:", requestError);
      setError(
        requestError.response?.data?.error ||
          requestError.message ||
          "Could not delete household details. Please try again."
      );
    } finally {
      setDeleting(false);
    }
  };

  const updateSource = (index, field, value) => {
    updateDraft((current) => ({
      ...current,
      sources: current.sources.map((source, sourceIndex) =>
        sourceIndex === index ? { ...source, [field]: value } : source
      ),
    }));
  };

  const addSource = () => {
    updateDraft((current) => ({
      ...current,
      sources: [
        ...current.sources,
        { type: "", frequency: "", duration_minutes: null },
      ],
    }));
  };

  const environment = draft.environment || {};
  const sourceIntelligence = insights?.source_intelligence || [];
  const prioritySources = sourceIntelligence.filter(
    (source) => source.priority === "high" || source.priority === "moderate"
  );
  const showKitchenFollowups =
    draft.cooking.fuels.length > 0 ||
    ["yes", "sometimes"].includes(draft.cooking.visible_smoke) ||
    ["yes", "sometimes"].includes(draft.cooking.smoke_spreads) ||
    ["yes", "sometimes"].includes(draft.cooking.discomfort);
  const indoorHoursField = (
    <Field
      label="Time spent indoors per day"
      description="An estimate helps interpret household exposure context."
    >
      <div className="household-input-with-unit">
        <input
          type="number"
          min="0"
          max="24"
          step="0.5"
          value={draft.indoor_hours ?? ""}
          onChange={(event) => updateDraft((current) => ({
            ...current,
            indoor_hours:
              event.target.value === "" ? null : Number(event.target.value),
          }))}
          aria-label="Time spent indoors per day in hours"
        />
        <span>hours</span>
      </div>
    </Field>
  );
  const cookingFields = (
    <section className="household-form-section">
      <h3>Cooking and kitchen smoke</h3>
      <ChoiceList
        label="Cooking fuel used"
        options={HOUSEHOLD_FUEL_OPTIONS}
        values={draft.cooking.fuels}
        onChange={(fuels) => changeCooking("fuels", fuels)}
        description="Select all that apply."
      />
      <div className="household-form-grid">
        <Field label="Cooking time per day">
          <div className="household-input-with-unit">
            <input
              type="number"
              min="0"
              max="1440"
              step="1"
              value={draft.cooking.duration_minutes ?? ""}
              onChange={(event) => changeCooking(
                "duration_minutes",
                event.target.value === "" ? null : Number(event.target.value)
              )}
              aria-label="Cooking time per day in minutes"
            />
            <span>minutes</span>
          </div>
        </Field>
        <Field label="Cooking frequency">
          <Select
            value={draft.cooking.frequency}
            options={COOKING_FREQUENCIES}
            onChange={(value) => changeCooking("frequency", value)}
          />
        </Field>
        <Field label="Visible cooking smoke?">
          <Select
            value={draft.cooking.visible_smoke}
            options={YES_NO_OPTIONS}
            onChange={(value) => changeCooking("visible_smoke", value)}
          />
        </Field>
        {showKitchenFollowups && (
          <>
            <Field label="Smoke spreads beyond the kitchen?">
              <Select
                value={draft.cooking.smoke_spreads}
                options={YES_NO_OPTIONS}
                onChange={(value) => changeCooking("smoke_spreads", value)}
              />
            </Field>
            <Field label="Discomfort during cooking?">
              <Select
                value={draft.cooking.discomfort}
                options={YES_NO_OPTIONS}
                onChange={(value) => changeCooking("discomfort", value)}
              />
            </Field>
          </>
        )}
      </div>
      {!showKitchenFollowups && (
        <p className="household-field-help">
          Report a fuel or smoke answer to show related follow-up questions.
        </p>
      )}
    </section>
  );
  const sourceFields = (
    <section className="household-form-section">
      <div className="household-section-heading">
        <h3>Other indoor sources</h3>
        <button type="button" className="btn-secondary" onClick={addSource}>
          Add a source
        </button>
      </div>
      <p className="household-section-description">
        Include smoke, dust, dampness, pets, or cleaning products.
      </p>
      {draft.sources.length === 0 ? (
        <p className="household-empty-sources">No additional sources added.</p>
      ) : (
        <div className="household-source-list">
          {draft.sources.map((source, index) => (
            <div className="household-source-row" key={`source-${index}`}>
              <Field label="Indoor source">
                <select
                  value={source.type}
                  onChange={(event) => updateSource(index, "type", event.target.value)}
                >
                  <option value="">Choose a source</option>
                  {HOUSEHOLD_SOURCE_GROUPS.map((group) => {
                    const options = HOUSEHOLD_SOURCE_OPTIONS.filter(([option]) =>
                      group.options.includes(option) &&
                      (option === source.type ||
                        !draft.sources.some((item, itemIndex) =>
                          itemIndex !== index && item.type === option
                        ))
                    );
                    return options.length ? (
                      <optgroup label={group.label} key={group.label}>
                        {options.map(([option, label]) => (
                          <option value={option} key={option}>{label}</option>
                        ))}
                      </optgroup>
                    ) : null;
                  })}
                </select>
              </Field>
              <Field label="Frequency">
                <Select
                  value={source.frequency}
                  options={HOUSEHOLD_FREQUENCY_OPTIONS}
                  onChange={(value) => updateSource(index, "frequency", value)}
                />
              </Field>
              <Field label="Duration per occurrence">
                <div className="household-input-with-unit">
                  <input
                    type="number"
                    min="0"
                    max="1440"
                    step="1"
                    value={source.duration_minutes ?? ""}
                    onChange={(event) => updateSource(
                      index,
                      "duration_minutes",
                      event.target.value === "" ? null : Number(event.target.value)
                    )}
                    aria-label={`Source ${index + 1} exposure duration in minutes`}
                  />
                  <span>minutes</span>
                </div>
              </Field>
              <button
                type="button"
                className="household-remove-source"
                onClick={() => updateDraft((current) => ({
                  ...current,
                  sources: current.sources.filter((_, sourceIndex) =>
                    sourceIndex !== index
                  ),
                }))}
                aria-label={`Remove source ${index + 1}`}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
      <Field label="Other source details">
        <textarea
          rows={2}
          maxLength={300}
          value={draft.other_sources}
          onChange={(event) => updateDraft((current) => ({
            ...current,
            other_sources: event.target.value,
          }))}
          placeholder="Optional details about sources not listed"
        />
      </Field>
    </section>
  );
  const ventilationFields = (
    <section className="household-form-section">
      <ChoiceList
        label="Kitchen ventilation options"
        options={VENTILATION_OPTIONS}
        values={draft.cooking.ventilation}
        onChange={(ventilation) => changeCooking("ventilation", ventilation)}
        description="Select all that apply."
      />
      <div className="household-form-grid">
        {[
          ["windows", "Window opening habits"],
          ["ventilation_practice", "Home ventilation or cross-airflow"],
          ["kitchen_chimney", "Kitchen chimney availability"],
          ["air_conditioning", "Air conditioning availability"],
        ].map(([field, label]) => (
          <Field label={label} key={field}>
            <Select
              value={draft.environment[field]}
              options={ENVIRONMENT_OPTIONS[field]}
              onChange={(value) => changeEnvironment(field, value)}
            />
          </Field>
        ))}
        <Field label="Kitchen exhaust fan availability">
          <Select
            value={kitchenExhaust}
            options={ENVIRONMENT_OPTIONS.exhaust_fan}
            onChange={(value) => {
              setKitchenExhaust(value);
              changeEnvironment("exhaust_fan", value);
            }}
          />
        </Field>
        {environment.air_conditioning === "yes" && (
          <Field label="How often is air conditioning used?">
            <Select
              value={environment.air_conditioning_usage}
              options={ENVIRONMENT_OPTIONS.air_conditioning_usage}
              onChange={(value) => changeEnvironment("air_conditioning_usage", value)}
            />
          </Field>
        )}
      </div>
    </section>
  );
  const protectionFields = (
    <section className="household-form-section">
      <div className="household-form-grid">
        <Field label="Air purifier availability">
          <Select
            value={airPurifier}
            options={ENVIRONMENT_OPTIONS.air_purifier}
            onChange={(value) => {
              setAirPurifier(value);
              changeEnvironment("air_purifier", value);
            }}
          />
        </Field>
        <Field label="N95 mask use">
          <Select
            value={n95Usage}
            options={[
              ["regularly", "Regularly"],
              ["sometimes", "Sometimes"],
              ["never", "Never"],
              ["unknown", "Not sure"],
            ]}
            onChange={(value) => {
              setError("");
              setMessage("");
              setN95Usage(value);
            }}
          />
        </Field>
        <Field
          label="Other protection or maintenance notes"
          description="For example, purifier use or filter changes."
        >
          <textarea
            rows={2}
            maxLength={400}
            value={draft.other_protection}
            onChange={(event) => updateDraft((current) => ({
              ...current,
              other_protection: event.target.value,
            }))}
            placeholder="Optional measures or maintenance"
          />
        </Field>
      </div>
      <p className="household-field-help">
        Equipment availability does not measure indoor air quality.
      </p>
    </section>
  );
  const editAllFields = (
    <>
      <section className="household-form-section">
        <h3>Home Environment</h3>
        {indoorHoursField}
      </section>
      {cookingFields}
      {sourceFields}
      <section className="household-form-section">
        <h3>Ventilation and Air Circulation</h3>
        {ventilationFields}
      </section>
      <section className="household-form-section">
        <h3>Protection and Equipment</h3>
        {protectionFields}
      </section>
    </>
  );
  const clearSection = (section) => {
    updateDraft((current) => {
      if (section === "household-environment") {
        return { ...current, indoor_hours: null };
      }
      if (section === "household-sources") {
        return { ...current, sources: [], other_sources: "" };
      }
      if (section === "household-cooking") {
        return {
          ...current,
          cooking: {
            ...current.cooking,
            fuels: [],
            duration_minutes: null,
            frequency: "",
            visible_smoke: "",
            smoke_spreads: "",
            discomfort: "",
          },
        };
      }
      if (section === "household-ventilation") {
        return {
          ...current,
          cooking: { ...current.cooking, ventilation: [] },
          environment: {
            ...current.environment,
            windows: "",
            ventilation_practice: "",
            kitchen_chimney: "",
            exhaust_fan: "",
            air_conditioning: "",
            air_conditioning_usage: "",
          },
        };
      }
      if (section === "household-protection") {
        return {
          ...current,
          environment: { ...current.environment, air_purifier: "" },
          other_protection: "",
        };
      }
      return makeDraft(null);
    });
    if (section === "household-protection" || section === "household-details") {
      setAirPurifier("");
      setKitchenExhaust("");
    } else if (section === "household-ventilation") {
      setKitchenExhaust("");
    }
    if (section === "household-protection" || section === "household-details") {
      setN95Usage("");
    }
    setMessage("Draft answers cleared. Save this section to keep the changes.");
  };
  const renderEditorSection = (section, title, description, children) =>
    activeSection === section ? (
      <section
        className="household-assessment-card household-editor-section"
        id={section}
        aria-labelledby={`${section}-title`}
      >
        <div className="household-section-heading">
          <div>
            <h2 id={`${section}-title`}>{title}</h2>
            <p>{description}</p>
          </div>
        </div>
        <form className="household-form" onSubmit={save}>
          {children}
          {error && <p className="household-form-message error-message" role="alert">{error}</p>}
          {message && <p className="household-form-message success-message" role="status">{message}</p>}
          <div className="household-form-actions">
            <button type="submit" className="refresh-button" disabled={saving || deleting}>
              <Save size={16} aria-hidden="true" />
              {saving ? "Saving..." : `Save ${title.toLowerCase()}`}
            </button>
            <button
              type="button"
              className="button-quiet"
              disabled={saving || deleting}
              onClick={() => clearSection(section)}
            >
              Clear this section
            </button>
            {section === "household-details" && householdProfile && (
              <button
                type="button"
                className="button-quiet household-delete-button"
                disabled={saving || deleting}
                onClick={remove}
              >
                <Trash2 size={16} aria-hidden="true" />
                {deleting ? "Deleting..." : "Delete saved household details"}
              </button>
            )}
          </div>
        </form>
      </section>
    ) : null;

  return (
    <div className="household-page">
      {activeSection === "household-overview" && (
        <>
          <section
            className={`household-overview ${savedAssessment ? `level-${savedAssessment.level}` : "level-unreported"}`}
            id="household-overview"
            aria-labelledby="household-overview-title"
          >
            <div className="household-overview-main">
              <span className="household-home-icon">
                <Home size={22} aria-hidden="true" />
              </span>
              <div>
                <p className="eyebrow">Home Concern Snapshot</p>
                <h2 id="household-overview-title">
                  {savedAssessment
                    ? `${savedAssessment.level[0].toUpperCase()}${savedAssessment.level.slice(1)} Reported Concern`
                    : "No Concern Level Available"}
                </h2>
                <p>
                  Based on saved household information. Indoor air quality is not measured.
                </p>
              </div>
              <div className="household-concern-indicator" role="status">
                <span>Reported Concern</span>
                <strong>
                  {savedAssessment
                    ? savedAssessment.level[0].toUpperCase() + savedAssessment.level.slice(1)
                    : "Not Assessed"}
                </strong>
              </div>
            </div>
            {savedAssessment?.factors?.length > 0 && (
              <ul className="household-overview-factors">
                {savedAssessment.factors.slice(0, 4).map((factor) => (
                  <li key={factor}>{factor}</li>
                ))}
              </ul>
            )}
            <div className="household-overview-footer">
              <span>
                <span className="household-report-marker" aria-hidden="true" />
                User-Reported Information <span aria-hidden="true">·</span>{" "}
                Last Updated {formatUpdatedAt(householdUpdatedAt)}
              </span>
              <button type="button" className="button-quiet" onClick={onOpenDetails}>
                {householdProfile ? "Update Home Details" : "Add Home Details"}
              </button>
            </div>
          </section>

          <div className="household-overview-dashboard">
            <section
              className="household-overview-card household-overview-home"
              aria-labelledby="household-overview-home-title"
            >
              <div className="household-overview-card-heading">
                <div>
                  <p className="eyebrow">Saved Household Information</p>
                  <h3 id="household-overview-home-title">Your Home Environment</h3>
                </div>
                <Home size={19} aria-hidden="true" />
              </div>
              <div className="household-overview-category-grid">
                {overviewData.categories.map((category) => (
                  <article
                    className="household-overview-category"
                    key={category.id}
                  >
                    <div className="household-overview-category-heading">
                      <h4>{category.title}</h4>
                      <span className={category.completed ? "reported" : "unreported"}>
                        {category.completed ? "Reported" : "Needs information"}
                      </span>
                    </div>
                    <p>{category.summary}</p>
                    <button
                      type="button"
                      className="household-overview-update"
                      onClick={() => onOpenSection(category.sectionId)}
                    >
                      Update <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </article>
                ))}
              </div>
            </section>

            <section
              className="household-overview-card"
              aria-labelledby="household-overview-activity-title"
            >
              <div className="household-overview-card-heading">
                <div>
                  <p className="eyebrow">Daily Activity Tracker</p>
                  <h3 id="household-overview-activity-title">Today's Household Activity</h3>
                </div>
                <Activity size={19} aria-hidden="true" />
              </div>
              {activitiesLoading ? (
                <p className="household-overview-empty" role="status">
                  Loading today's reported activities…
                </p>
              ) : activityError ? (
                <p className="household-overview-empty" role="alert">
                  {activityError}
                </p>
              ) : todayActivities.length ? (
                <>
                  <div className="household-overview-stat-row">
                    <div>
                      <strong>{todayActivities.length}</strong>
                      <span>activities</span>
                    </div>
                    <div>
                      <strong>
                        {todayActivities.some((item) =>
                          Number.isFinite(Number(item.duration_minutes))
                        )
                          ? `${todayActivities.reduce(
                              (total, item) =>
                                total + (
                                  Number.isFinite(Number(item.duration_minutes))
                                    ? Number(item.duration_minutes)
                                    : 0
                                ),
                              0
                            )} min`
                          : "Not reported"}
                      </strong>
                      <span>reported duration</span>
                    </div>
                  </div>
                  <p className="household-overview-latest">
                    Latest: <strong>{todayActivities[todayActivities.length - 1].name}</strong>
                    {" · "}{formatActivityTime(
                      todayActivities[todayActivities.length - 1].start_time
                    )}
                  </p>
                </>
              ) : (
                <p className="household-overview-empty">
                  No household activities have been reported today.
                </p>
              )}
              <button
                type="button"
                className="household-overview-update"
                onClick={() => onOpenSection("household-tracker")}
              >
                {todayActivities.length ? "Open activity log" : "Record an activity"}
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </section>

            <section
              className="household-overview-card"
              aria-labelledby="household-overview-recommendations-title"
            >
              <div className="household-overview-card-heading">
                <div>
                  <p className="eyebrow">Based on Saved Reports</p>
                  <h3 id="household-overview-recommendations-title">
                    Personalized Home Recommendations
                  </h3>
                </div>
                <Lightbulb size={19} aria-hidden="true" />
              </div>
              {overviewRecommendations.length ? (
                <ul className="household-overview-recommendations">
                  {overviewRecommendations.slice(0, 3).map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p className="household-overview-empty">
                  {savedAssessment
                    ? "Your saved details do not currently produce a specific recommendation."
                    : "Add household details to receive recommendations based on your reports."}
                </p>
              )}
              <button
                type="button"
                className="household-overview-update"
                onClick={() => onOpenSection("household-recommendations")}
              >
                View complete recommendations
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </section>

            <section
              className="household-overview-card household-overview-completion"
              aria-labelledby="household-overview-completion-title"
            >
              <div className="household-overview-card-heading">
                <div>
                  <p className="eyebrow">Household Profile</p>
                  <h3 id="household-overview-completion-title">Home Profile Completion</h3>
                </div>
                <ShieldCheck size={19} aria-hidden="true" />
              </div>
              <p className="household-overview-completion-count">
                {overviewData.completedCount} of {overviewData.categories.length} sections have saved information.
              </p>
              <ul className="household-overview-completion-list">
                {overviewData.categories.map((category) => (
                  <li key={category.id}>
                    <span className={category.completed ? "reported" : "unreported"}>
                      {category.completed ? "Reported" : "Not reported"}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenSection(category.sectionId)}
                    >
                      {category.title}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </>
      )}

      {renderEditorSection(
        "household-environment",
        "Home Environment",
        "Share a few optional details about time spent at home.",
        <div className="household-form-grid">{indoorHoursField}</div>
      )}
      {renderEditorSection(
        "household-sources",
        "Indoor Pollution Sources",
        "Record other indoor smoke, dust, dampness, pets, or cleaning products.",
        sourceFields
      )}
      {renderEditorSection(
        "household-cooking",
        "Kitchen Smoke And Cooking",
        "Tell us about cooking fuel, time, smoke, and related discomfort.",
        cookingFields
      )}
      {renderEditorSection(
        "household-ventilation",
        "Ventilation And Air Circulation",
        "Report window, airflow, and kitchen extraction habits.",
        ventilationFields
      )}
      {renderEditorSection(
        "household-protection",
        "Protection And Equipment",
        "Record available equipment and reported protection practices.",
        protectionFields
      )}
      {activeSection === "household-recommendations" && (
        <section
          className="household-recommendations-section"
          id="household-recommendations"
          aria-labelledby="household-recommendations-title"
        >
          <div className="household-section-heading">
            <div>
              <p className="eyebrow">Personalized Home Recommendations</p>
              <h2 id="household-recommendations-title">Practical Next Steps</h2>
            </div>
            <p>Based on your reported conditions.</p>
          </div>
          {insightsLoading ? (
            <p className="household-empty-state">Preparing recommendations from your saved home details...</p>
          ) : insightsError ? (
            <p className="error-message" role="alert">{insightsError}</p>
          ) : prioritySources.length > 0 ? (
            <div className="household-priority-recommendations">
              {prioritySources.slice(0, 4).map((source) => (
                <article
                  className={`household-priority-recommendation priority-${source.priority}`}
                  key={source.id}
                >
                  <span className="household-priority-label">
                    {`${source.priority[0].toUpperCase()}${source.priority.slice(1)} Priority`}
                  </span>
                  <h3>{source.name}</h3>
                  <p>
                    <strong>Reported condition:</strong>{" "}
                    {source.name} - {source.frequency}
                    {source.duration_minutes != null
                      ? ` - ${source.duration_minutes} minutes`
                      : ""}
                  </p>
                  <p><strong>Why it matters:</strong> {source.why}</p>
                  <ul>
                    {source.precautions.map((precaution) => (
                      <li key={precaution}>{precaution}</li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          ) : (
            <div className="household-recommendation-empty">
              <strong>No priority changes are suggested from the saved details.</strong>
              {savedAssessment?.factors?.[0] && (
                <p><strong>Based on your report:</strong> {savedAssessment.factors[0]}</p>
              )}
              <p>
                {savedAssessment?.recommendations?.[0] ||
                  "Add or update household details to receive practical guidance."}
              </p>
            </div>
          )}
          {initialPersonalizedGuidance?.factors?.length > 0 ? (
            <div className="household-profile-guidance">
              <h3>Personal Health Considerations</h3>
              <ul className="household-factor-list">
                {initialPersonalizedGuidance.factors.map((factor) => (
                  <li key={factor}>{factor}</li>
                ))}
              </ul>
              {initialPersonalizedGuidance.recommendations?.length > 0 && (
                <ul className="household-recommendation-list">
                  {initialPersonalizedGuidance.recommendations.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          ) : initialPersonalizedGuidance?.guidance_type === "general" ? (
            <p className="household-measurement-note">
              General guidance is shown; no matching personal-health conditions
              or sensitivities were reported.
            </p>
          ) : null}
          <p className="household-medical-note">
            These are environmental suggestions, not indoor measurements or medical advice.
          </p>
        </section>
      )}
      {renderEditorSection(
        "household-details",
        householdProfile ? "Edit Home Details" : "Add Home Details",
        "Review or update all household answers. Individual sections save independently.",
        editAllFields
      )}
    </div>
  );
}

function HouseholdExposure() {
  const {
    healthProfile,
    householdProfile,
    householdUpdatedAt,
    householdLoading,
    householdError,
    householdPersonalizedGuidance,
    saveHouseholdProfile,
    saveHealthProfile,
    deleteHouseholdProfile,
    accountId,
    selectedLocation,
    airQualityLocationLoading,
    healthProfileLoading,
  } = useUserPreferences();
  const [activities, setActivities] = useState([]);
  const [activitiesLoading, setActivitiesLoading] = useState(true);
  const [activityError, setActivityError] = useState("");
  const [insights, setInsights] = useState(null);
  const [insightsLoading, setInsightsLoading] = useState(true);
  const [insightsError, setInsightsError] = useState("");
  const [activityEditor, setActivityEditor] = useState(null);
  const [savingActivity, setSavingActivity] = useState(false);
  const [activeSection, setActiveSection] = useState("household-overview");
  const openHouseholdSection = (sectionId) => {
    setActiveSection(sectionId);
    if (window.location.hash !== `#${sectionId}`) {
      window.location.hash = sectionId;
    }
  };
  const openHouseholdDetails = () => {
    openHouseholdSection("household-details");
  };
  const refreshHouseholdInsights = async () => {
    setInsightsLoading(true);
    try {
      const response = await getHouseholdInsights(selectedLocation);
      setInsights(response.data);
      setInsightsError("");
    } catch (requestError) {
      console.error("Could not refresh household exposure insights:", requestError);
      setInsights(null);
      setInsightsError(
        requestError.response?.data?.error ||
          "Could not refresh household exposure insights."
      );
    } finally {
      setInsightsLoading(false);
    }
  };

  const today = new Date();
  const todayPrefix = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("-");

  useEffect(() => {
    const updateActiveSection = () => {
      const sectionId = window.location.hash.slice(1);
      setActiveSection(
        HOUSEHOLD_NAV_ITEMS.some(([id]) => id === sectionId)
          ? sectionId
          : "household-overview"
      );
    };
    window.addEventListener("hashchange", updateActiveSection);
    updateActiveSection();
    return () => window.removeEventListener("hashchange", updateActiveSection);
  }, []);

  useEffect(() => {
    if (airQualityLocationLoading || healthProfileLoading) return undefined;
    let active = true;
    const timer = window.setTimeout(() => {
      setInsightsLoading(true);
      Promise.all([
        getHouseholdActivities(),
        getHouseholdInsights(selectedLocation),
      ])
        .then(([activityResult, insightResult]) => {
          if (!active) return;
          setActivities(activityResult.data.activities || []);
          setInsights(insightResult.data);
          setActivityError("");
          setInsightsError("");
        })
        .catch((requestError) => {
          if (!active) return;
          setActivityError(
            requestError.response?.data?.error ||
              "Could not load household activity data."
          );
          setInsightsError("Could not load household exposure insights.");
        })
        .finally(() => {
          if (active) {
            setActivitiesLoading(false);
            setInsightsLoading(false);
          }
        });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    accountId,
    airQualityLocationLoading,
    healthProfileLoading,
    selectedLocation,
  ]);

  const startActivityEditor = (activity = null) => {
    const now = new Date();
    const oneHourLater = new Date(now.getTime() + 60 * 60 * 1000);
    const toLocalInput = (date) => [
      date.getFullYear(),
      "-",
      String(date.getMonth() + 1).padStart(2, "0"),
      "-",
      String(date.getDate()).padStart(2, "0"),
      "T",
      String(date.getHours()).padStart(2, "0"),
      ":",
      String(date.getMinutes()).padStart(2, "0"),
    ].join("");
    setActivityEditor(activity ? { ...activity } : {
      id: "",
      name: "",
      category: "cooking",
      start_time: toLocalInput(now),
      end_time: toLocalInput(oneHourLater),
      duration_minutes: 60,
      room: "",
      notes: "",
    });
  };
  const editActivityFromHistory = (activity) => {
    setActiveSection("household-tracker");
    if (window.location.hash !== "#household-tracker") {
      window.history.pushState(null, "", "#household-tracker");
    }
    startActivityEditor(activity);
  };

  const saveActivity = async (event) => {
    event.preventDefault();
    if (!activityEditor?.name?.trim()) {
      setActivityError("Enter a name for this household activity.");
      return;
    }
    setSavingActivity(true);
    setActivityError("");
    try {
      const payload = {
        ...activityEditor,
        duration_minutes:
          activityEditor.duration_minutes === ""
            ? null
            : Number(activityEditor.duration_minutes),
      };
      const result = activityEditor.id
        ? await updateHouseholdActivity(activityEditor.id, payload)
        : await createHouseholdActivity(payload);
      setActivities((current) => {
        if (activityEditor.id) {
          return current
            .map((item) => item.id === activityEditor.id ? result.data.activity : item)
            .sort((a, b) => b.start_time.localeCompare(a.start_time));
        }
        return [result.data.activity, ...current]
          .sort((a, b) => b.start_time.localeCompare(a.start_time));
      });
      setActivityEditor(null);
      await refreshHouseholdInsights();
    } catch (requestError) {
      setActivityError(
        requestError.response?.data?.error ||
          "Could not save the household activity."
      );
    } finally {
      setSavingActivity(false);
    }
  };

  const removeActivity = async (activityId) => {
    setActivityError("");
    try {
      await deleteHouseholdActivity(activityId);
      setActivities((current) => current.filter((item) => item.id !== activityId));
      await refreshHouseholdInsights();
    } catch (requestError) {
      setActivityError(
        requestError.response?.data?.error ||
          "Could not delete the household activity."
      );
    }
  };

  const todayActivities = activities
    .filter((activity) => activity.start_time?.startsWith(todayPrefix))
    .sort((a, b) => a.start_time.localeCompare(b.start_time));

  if (householdLoading) {
    return <LoadingState message="Loading household exposure details..." />;
  }

  return (
    <div className="household-exposure-page">
      <PageHeader
        title="Home Air Quality"
        description="Personalized guidance from reported home conditions."
      />
      {householdError && (
        <p className="household-form-message error-message" role="alert">
          {householdError}
        </p>
      )}

      <nav className="household-section-nav" aria-label="Home Air Quality sections">
        {HOUSEHOLD_NAV_ITEMS.map(([id, label]) => (
          <a
            href={`#${id}`}
            key={id}
            className={activeSection === id ? "active" : ""}
            aria-current={activeSection === id ? "location" : undefined}
            onClick={() => {
              if (id === "household-details") {
                openHouseholdDetails();
              } else {
                setActiveSection(id);
              }
            }}
          >
            {label}
          </a>
        ))}
      </nav>

      <HouseholdExposureForm
        key={accountId || "account"}
        activeSection={activeSection}
        householdProfile={householdProfile}
        householdUpdatedAt={householdUpdatedAt}
        healthProfile={healthProfile}
        insights={insights}
        insightsLoading={insightsLoading}
        insightsError={insightsError}
        todayActivities={todayActivities}
        activitiesLoading={activitiesLoading}
        activityError={activityError}
        initialPersonalizedGuidance={householdPersonalizedGuidance}
        saveHouseholdProfile={saveHouseholdProfile}
        saveHealthProfile={saveHealthProfile}
        deleteHouseholdProfile={deleteHouseholdProfile}
        refreshHouseholdInsights={refreshHouseholdInsights}
        onOpenDetails={openHouseholdDetails}
        onOpenSection={openHouseholdSection}
      />

      {activeSection === "household-tracker" && (
      <section className="household-functional-dashboard" aria-label="Household exposure dashboard">
        <div className="household-dashboard-actions">
          <button type="button" className="refresh-button" onClick={() => startActivityEditor()}>
            <Plus size={16} aria-hidden="true" />
            Record household activity
          </button>
          <a className="button-quiet" href="#household-details" onClick={openHouseholdDetails}>
            Update household information
          </a>
          <Link className="button-quiet" to="/profile">
            Update health profile
          </Link>
        </div>

        {activityEditor && (
          <form className="household-activity-editor" onSubmit={saveActivity}>
            <div className="household-section-heading">
              <div>
                <p className="eyebrow">Reported Activity</p>
                <h2>{activityEditor.id ? "Edit Activity" : "Record a Home Activity"}</h2>
              </div>
              <button type="button" className="button-quiet" onClick={() => setActivityEditor(null)}>
                Cancel
              </button>
            </div>
            <div className="household-form-grid">
              <Field label="Activity name">
                <input
                  value={activityEditor.name}
                  maxLength={80}
                  onChange={(event) => setActivityEditor((current) => ({
                    ...current,
                    name: event.target.value,
                  }))}
                  placeholder="Example: Evening cooking"
                />
              </Field>
              <Field label="Source category">
                <select
                  value={activityEditor.category}
                  onChange={(event) => setActivityEditor((current) => ({
                    ...current,
                    category: event.target.value,
                  }))}
                >
                  <option value="cooking">Cooking</option>
                  <option value="mosquito_coil">Mosquito coil</option>
                  <option value="incense">Incense or camphor</option>
                  <option value="cleaning">Cleaning</option>
                  <option value="tobacco_smoke">Tobacco smoke</option>
                  <option value="windows">Window opening or closing</option>
                  <option value="exhaust">Exhaust fan or chimney</option>
                  <option value="dust">Dust</option>
                  <option value="mould">Mould or dampness task</option>
                  <option value="pet_dander">Pet activity</option>
                  <option value="outdoor_entry">Outdoor pollution entry</option>
                  <option value="other">Other</option>
                </select>
              </Field>
              <Field label="Start time">
                <input
                  type="datetime-local"
                  value={activityEditor.start_time}
                  onChange={(event) => setActivityEditor((current) => ({
                    ...current,
                    start_time: event.target.value,
                  }))}
                />
              </Field>
              <Field label="End time">
                <input
                  type="datetime-local"
                  value={activityEditor.end_time || ""}
                  onChange={(event) => setActivityEditor((current) => ({
                    ...current,
                    end_time: event.target.value,
                  }))}
                />
              </Field>
              <Field label="Duration">
                <div className="household-input-with-unit">
                  <input
                    type="number"
                    min="1"
                    max="1440"
                    value={activityEditor.duration_minutes ?? ""}
                    onChange={(event) => setActivityEditor((current) => ({
                      ...current,
                      duration_minutes: event.target.value,
                    }))}
                  />
                  <span>minutes</span>
                </div>
              </Field>
              <Field label="Room or location">
                <input
                  value={activityEditor.room || ""}
                  maxLength={80}
                  onChange={(event) => setActivityEditor((current) => ({
                    ...current,
                    room: event.target.value,
                  }))}
                  placeholder="Kitchen, bedroom, living room..."
                />
              </Field>
              <Field label="Optional notes">
                <textarea
                  rows={2}
                  maxLength={300}
                  value={activityEditor.notes || ""}
                  onChange={(event) => setActivityEditor((current) => ({
                    ...current,
                    notes: event.target.value,
                  }))}
                  placeholder="Fuel, visible smoke, ventilation, or other context"
                />
              </Field>
            </div>
            <div className="household-form-actions">
              <button type="submit" className="refresh-button" disabled={savingActivity}>
                <Save size={16} aria-hidden="true" />
                {savingActivity ? "Saving..." : "Save activity"}
              </button>
            </div>
          </form>
        )}

        {activityError && <p className="household-form-message error-message" role="alert">{activityError}</p>}

        <section
          className="household-assessment-card household-tracker-card"
          id="household-tracker"
          aria-labelledby="household-tracker-title"
        >
          <div className="household-section-heading">
            <div>
              <p className="eyebrow">Daily Activity Tracker</p>
              <h2 id="household-tracker-title">
                {todayActivities.length
                  ? `${todayActivities.length} Activities Reported Today`
                  : "No Activities Reported Today"}
              </h2>
            </div>
            <p>Self-reported activities; no sensor readings.</p>
          </div>
          {activitiesLoading ? (
            <p>Loading your daily timeline...</p>
          ) : todayActivities.length ? (
            <div className="household-timeline">
              {todayActivities.map((activity) => (
                <div className="household-timeline-entry" key={activity.id}>
                  <Clock3 size={15} aria-hidden="true" />
                  <div>
                    <strong>{activity.name}</strong>
                    <p>
                      {new Date(activity.start_time).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                      {activity.end_time
                        ? `–${new Date(activity.end_time).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`
                        : ""}
                      {" · "}{activity.duration_minutes} min
                      {activity.category ? ` · ${activity.category.replace(/_/g, " ")}` : ""}
                      {activity.room ? ` · ${activity.room}` : ""}
                    </p>
                    {activity.notes && <small>{activity.notes}</small>}
                  </div>
                  <button type="button" className="household-icon-button" onClick={() => startActivityEditor(activity)} aria-label={`Edit ${activity.name}`}>
                    <Edit3 size={15} aria-hidden="true" />
                  </button>
                  <button type="button" className="household-icon-button" onClick={() => removeActivity(activity.id)} aria-label={`Delete ${activity.name}`}>
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p>No activity recorded. Record one to start today’s timeline.</p>
          )}
        </section>


      </section>
      )}

      {activeSection === "household-history" && (
        <section
          className="household-assessment-card household-history-section"
          id="household-history"
          aria-labelledby="household-history-title"
        >
          <div className="household-section-heading">
            <div>
              <p className="eyebrow">Activity History</p>
              <h2 id="household-history-title">
                {activities.length
                  ? `${activities.length} Saved Activities`
                  : "No Activity History"}
              </h2>
            </div>
            <p>Self-reported records from all dates.</p>
          </div>
          {activityError && (
            <p className="household-form-message error-message" role="alert">
              {activityError}
            </p>
          )}
          {activitiesLoading ? (
            <p>Loading saved activities...</p>
          ) : activities.length ? (
            <div className="household-history-list">
              {activities.map((activity) => (
                <div className="household-history-entry" key={activity.id}>
                  <div>
                    <strong>{activity.name}</strong>
                    <small>
                      {new Date(activity.start_time).toLocaleString("en-IN", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                      {" - "}{activity.duration_minutes} min
                      {activity.category
                        ? ` - ${activity.category.replace(/_/g, " ")}`
                        : ""}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="household-icon-button"
                    onClick={() => editActivityFromHistory(activity)}
                    aria-label={`Edit ${activity.name}`}
                  >
                    <Edit3 size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="household-icon-button"
                    onClick={() => removeActivity(activity.id)}
                    aria-label={`Delete ${activity.name}`}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p>No household activities have been recorded yet.</p>
          )}
        </section>
      )}

    </div>
  );
}

export default HouseholdExposure;
