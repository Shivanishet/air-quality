import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { calculateHealthRisk } from "../services/api";
import { useUserPreferences } from "../contexts/user-preferences-context";
import { useAuth } from "../contexts/useAuth";
import { getAgeGroup } from "../utils/profile";
import ProfileLocationPicker from "./ProfileLocationPicker";
import SavedProfileInformation from "./SavedProfileInformation";

const PROFILE_SECTIONS = [
  { id: "personal", label: "Personal information" },
  { id: "health", label: "Health background" },
  { id: "routine", label: "Lifestyle & routine" },
  { id: "places", label: "Places" },
  { id: "indoor", label: "Indoor environment" },
];

const SECTION_FIELDS = {
  personal: [
    "full_name", "exact_age", "age_group", "gender", "preferred_language",
    "gender_description", "preferred_language_other", "main_location",
  ],
  health: [
    "health_conditions", "respiratory_conditions", "respiratory_sensitivity",
    "other_respiratory_sensitivity", "other_health_conditions", "sensitivities",
    "other_sensitivities", "symptoms", "other_symptoms", "symptom_frequency",
    "symptom_severity", "symptom_triggers", "symptom_context", "reaction_aqi",
    "previous_reactions", "medications", "health_precautions",
    "activity_restrictions", "preferences", "family_profiles",
  ],
  routine: [
    "occupation", "occupation_title", "activity_level", "outdoor_activities",
    "exercise_times", "usual_wake_time", "usual_sleep_time",
    "outdoor_exposure_minutes", "exposure_hours", "commute_type",
    "commute_minutes", "commute_times",
  ],
  places: ["locations"],
  indoor: ["environment", "protection"],
};

const CONDITION_GROUPS = [
  {
    key: "respiratory",
    label: "Respiratory",
    options: [
      ["asthma", "Asthma"],
      ["copd", "COPD"],
      ["chronic_bronchitis", "Chronic bronchitis"],
      ["allergic_rhinitis", "Allergic rhinitis"],
      ["sinusitis", "Sinusitis"],
      ["other", "Other respiratory condition"],
    ],
  },
  {
    key: "skin",
    label: "Skin",
    options: [
      ["eczema", "Eczema"],
      ["psoriasis", "Psoriasis"],
      ["atopic_dermatitis", "Atopic dermatitis"],
      ["contact_dermatitis", "Contact dermatitis"],
      ["urticaria", "Urticaria (hives)"],
      ["rosacea", "Rosacea"],
      ["sensitive_skin", "Sensitive skin"],
      ["other", "Other skin condition"],
    ],
  },
  {
    key: "eye_nose_throat",
    label: "Eye, nose & throat",
    options: [
      ["dry_sensitive_eyes", "Dry or sensitive eyes"],
      ["allergic_conjunctivitis", "Allergic conjunctivitis"],
      ["frequent_sneezing", "Frequent sneezing"],
      ["throat_irritation", "Throat irritation"],
      ["chronic_sinus_problems", "Chronic sinus problems"],
      ["other", "Other related condition"],
    ],
  },
  {
    key: "cardiovascular",
    label: "Heart & circulatory",
    options: [
      ["heart_disease", "Heart disease"],
      ["high_blood_pressure", "High blood pressure"],
      ["other", "Other cardiovascular condition"],
    ],
  },
  {
    key: "other",
    label: "Other health conditions",
    options: [
      ["diabetes", "Diabetes"],
      ["migraine", "Migraine"],
      ["reduced_immunity", "Reduced immunity"],
      ["sleep_related_breathing", "Sleep-related breathing problems"],
      ["pregnancy", "Pregnancy (optional)"],
      ["other", "Other relevant condition"],
    ],
  },
];

const SENSITIVITY_OPTIONS = [
  ["dust", "Dust"],
  ["pollen", "Pollen"],
  ["smoke", "Smoke"],
  ["pet_dander", "Pet dander"],
  ["mould", "Mould"],
  ["chemical_fumes", "Chemical fumes"],
  ["fragrances", "Strong fragrances"],
  ["other", "Other allergy or sensitivity"],
];

const SYMPTOM_OPTIONS = [
  ["coughing", "Coughing"],
  ["wheezing", "Wheezing"],
  ["breathlessness", "Breathlessness"],
  ["headaches", "Headaches"],
  ["skin_irritation", "Skin irritation"],
  ["itching", "Itching"],
  ["dry_watery_eyes", "Dry or watery eyes"],
  ["sneezing", "Sneezing"],
  ["throat_irritation", "Throat irritation"],
  ["other", "Other symptoms"],
];

function isPresent(value) {
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === "object") {
    return Object.values(value).some(isPresent);
  }
  return value !== null && value !== undefined && String(value).trim() !== "";
}

function getProfileDraft(profile = {}) {
  const draft = { ...profile };
  if (!Object.prototype.hasOwnProperty.call(profile.health_conditions || {}, "respiratory")) {
    const legacyConditions = Array.isArray(profile.respiratory_conditions)
      ? profile.respiratory_conditions
      : [];
    const mappedConditions = legacyConditions
      .filter((condition) =>
        CONDITION_GROUPS[0].options.some(([option]) => option === condition) &&
        condition !== "none"
      );
    if (profile.respiratory_sensitivity === "asthma") {
      mappedConditions.push("asthma");
    }
    if (mappedConditions.length > 0) {
      draft.health_conditions = {
        ...profile.health_conditions,
        respiratory: [...new Set(mappedConditions)],
      };
    }
  }
  return draft;
}

function omitEmptyObjectOptions(value) {
  if (Array.isArray(value) || !value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, item]) => item !== "")
      .map(([key, item]) => [key, omitEmptyObjectOptions(item)])
  );
}

function updateSelected(values, value) {
  if (value === "none") {
    return values.includes("none") ? [] : ["none"];
  }
  const withoutNone = values.filter((item) => item !== "none");
  return withoutNone.includes(value)
    ? withoutNone.filter((item) => item !== value)
    : [...withoutNone, value];
}

function MultiSelect({ label, options, values = [], onChange }) {
  return (
    <fieldset className="profile-options">
      <legend>{label} <span>Optional</span></legend>
      <div className="profile-option-grid">
        <label className="profile-check-option">
          <input
            type="checkbox"
            checked={values.includes("none")}
            onChange={() => onChange(updateSelected(values, "none"))}
          />
          <span>None</span>
        </label>
        {options.map(([value, title]) => (
          <label className="profile-check-option" key={value}>
            <input
              type="checkbox"
              checked={values.includes(value)}
              onChange={() => onChange(updateSelected(values, value))}
            />
            <span>{title}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Disclosure({ title, detail, children }) {
  return (
    <details className="profile-disclosure">
      <summary>
        <span>{title}</span>
        {detail && <small>{detail}</small>}
      </summary>
      <div className="profile-disclosure-content">{children}</div>
    </details>
  );
}

function FamilyProfilesEditor({ profiles = [], update }) {
  const updateMember = (index, transform) => {
    update(
      "family_profiles",
      profiles.map((member, currentIndex) =>
        currentIndex === index ? transform(member) : member
      )
    );
  };
  const addMember = () => {
    update("family_profiles", [
      ...profiles,
      {
        id: `family-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: "",
        relationship: "",
        exact_age: null,
        health_conditions: {},
        sensitivities: [],
        preferences: {},
      },
    ]);
  };

  return (
    <Disclosure
      title="Household members"
      detail={profiles.length ? `${profiles.length} saved` : "Optional"}
    >
      {profiles.map((member, index) => (
        <Disclosure
          title={member.name || `Household member ${index + 1}`}
          detail={member.relationship || "Details"}
          key={member.id}
        >
          <div className="profile-form-grid">
            <TextField
              label="Name"
              value={member.name}
              onChange={(value) =>
                updateMember(index, (current) => ({ ...current, name: value }))
              }
              maxLength={100}
              required
            />
            <SelectField
              label="Relationship"
              value={member.relationship}
              onChange={(value) =>
                updateMember(index, (current) => ({
                  ...current,
                  relationship: value,
                }))
              }
              options={[
                ["child", "Child"],
                ["parent", "Parent"],
                ["grandparent", "Grandparent"],
                ["other", "Other"],
              ]}
            />
            <TextField
              label="Exact age"
              type="number"
              value={member.exact_age}
              onChange={(value) =>
                updateMember(index, (current) => ({
                  ...current,
                  exact_age: value === "" ? null : Number(value),
                }))
              }
              min="1"
              max="120"
              step="1"
              required
            />
            <SelectField
              label="Preferred language"
              value={member.preferences?.preferred_language}
              onChange={(value) =>
                updateMember(index, (current) => {
                  const preferences = { ...current.preferences };
                  if (value) preferences.preferred_language = value;
                  else delete preferences.preferred_language;
                  return { ...current, preferences };
                })
              }
              options={[
                ["en", "English"], ["hi", "Hindi"], ["kn", "Kannada"],
                ["ta", "Tamil"], ["te", "Telugu"], ["ml", "Malayalam"],
                ["bn", "Bengali"], ["mr", "Marathi"], ["other", "Other"],
              ]}
            />
          </div>
          <div className="profile-condition-grid">
            {CONDITION_GROUPS.map(({ key, label, options }) => (
              <MultiSelect
                label={`${label} conditions`}
                options={options}
                values={member.health_conditions?.[key] || []}
                key={key}
                onChange={(values) =>
                  updateMember(index, (current) => ({
                    ...current,
                    health_conditions: {
                      ...(current.health_conditions || {}),
                      [key]: values,
                    },
                  }))
                }
              />
            ))}
          </div>
          <MultiSelect
            label="Allergies and sensitivities"
            options={SENSITIVITY_OPTIONS}
            values={member.sensitivities || []}
            onChange={(values) =>
              updateMember(index, (current) => ({
                ...current,
                sensitivities: values,
              }))
            }
          />
          <MultiSelect
            label="Preferred exercise times"
            options={[
              ["morning", "Morning"], ["afternoon", "Afternoon"],
              ["evening", "Evening"], ["no_preference", "No preference"],
            ]}
            values={member.preferences?.preferred_exercise_times || []}
            onChange={(values) =>
              updateMember(index, (current) => ({
                ...current,
                preferences: {
                  ...current.preferences,
                  preferred_exercise_times: values,
                },
              }))
            }
          />
          <button
            type="button"
            className="button-quiet profile-delete-button"
            onClick={() =>
              update(
                "family_profiles",
                profiles.filter((_, currentIndex) => currentIndex !== index)
              )
            }
          >
            Remove household member
          </button>
        </Disclosure>
      ))}
      <button
        type="button"
        className="btn-secondary"
        onClick={addMember}
        disabled={profiles.length >= 20}
      >
        Add household member
      </button>
    </Disclosure>
  );
}

function getGenderSelectValue(value) {
  const legacyValues = {
    woman: "female",
    man: "male",
    self_described: "prefer_not_to_say",
    female: "female",
    male: "male",
    non_binary: "non_binary",
    "non-binary": "non_binary",
    prefer_not_to_say: "prefer_not_to_say",
    "prefer not to say": "prefer_not_to_say",
  };
  if (typeof value !== "string") return value;
  const normalized = value.trim().toLowerCase();
  return legacyValues[normalized] || value;
}

function TextField({
  label,
  value,
  onChange,
  type = "text",
  required = false,
  ...props
}) {
  return (
    <label className="health-form-group">
      <span>{label} <small>{required ? "Required" : "Optional"}</small></span>
      <input
        type={type}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        {...props}
      />
    </label>
  );
}

function TextAreaField({ label, value, onChange, ...props }) {
  return (
    <label className="health-form-group">
      <span>{label} <small>Optional</small></span>
      <textarea
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value)}
        rows={3}
        {...props}
      />
    </label>
  );
}

function SelectField({ label, value, options, onChange }) {
  return (
    <label className="health-form-group">
      <span>{label} <small>Optional</small></span>
      <select value={value || ""} onChange={(event) => onChange(event.target.value)}>
        <option value="">Not specified</option>
        {options.map(([option, title]) => (
          <option value={option} key={option}>{title}</option>
        ))}
      </select>
    </label>
  );
}

function ProfileSection({ section, profile, update, user }) {
  if (section === "personal") {
    return (
      <div className="profile-form-grid">
        <TextField
          label="Full name"
          value={profile.full_name}
          onChange={(value) => update("full_name", value)}
          required
          maxLength={100}
          autoComplete="name"
        />
        <TextField
          label="Exact age"
          type="number"
          value={profile.exact_age}
          onChange={(value) => update("exact_age", value === "" ? null : Number(value))}
          required
          min="1"
          max="120"
          step="1"
        />
        <SelectField
          label="Gender"
          value={getGenderSelectValue(profile.gender)}
          onChange={(value) => update("gender", value)}
          options={[
            ["female", "Female"], ["male", "Male"], ["non_binary", "Non-binary"],
            ["prefer_not_to_say", "Prefer not to say"],
          ]}
        />
        <TextField
          label="Additional gender description"
          value={profile.gender_description}
          onChange={(value) => update("gender_description", value)}
          maxLength={80}
        />
        <SelectField
          label="Preferred language"
          value={profile.preferred_language}
          onChange={(value) => update("preferred_language", value)}
          options={[
            ["en", "English"], ["hi", "Hindi"], ["kn", "Kannada"],
            ["ta", "Tamil"], ["te", "Telugu"], ["ml", "Malayalam"],
            ["bn", "Bengali"], ["mr", "Marathi"], ["other", "Other"],
          ]}
        />
        {profile.preferred_language === "other" && (
          <TextField
            label="Other language"
            value={profile.preferred_language_other}
            onChange={(value) => update("preferred_language_other", value)}
            maxLength={60}
          />
        )}
        <ProfileLocationPicker
          idPrefix="profile"
          value={profile.main_location}
          onSelect={(value) => update("main_location", value)}
          required
        />
        {user?.name && !profile.full_name && (
          <button
            type="button"
            className="button-quiet profile-prefill-button"
            onClick={() => update("full_name", user.name)}
          >
            Use the name from your account
          </button>
        )}
      </div>
    );
  }

  if (section === "health") {
    const conditionCount = Object.values(profile.health_conditions || {})
      .flat()
      .filter((condition) => condition !== "none").length;
    return (
      <div className="profile-section-stack">
        <p className="profile-privacy-note">
          Optional health details tailor guidance; they do not diagnose conditions.
        </p>
        <Disclosure title="Health conditions" detail={`${conditionCount} selected`}>
          <div className="profile-condition-grid">
            {CONDITION_GROUPS.map(({ key, label, options }) => (
              <div key={key}>
                <MultiSelect
                  label={label}
                  options={options}
                  values={profile.health_conditions?.[key] || []}
                  onChange={(values) =>
                    update("health_conditions", {
                      ...profile.health_conditions,
                      [key]: values,
                    })
                  }
                />
                {key === "respiratory" &&
                  profile.respiratory_sensitivity === "allergies" && (
                    <p className="profile-legacy-note">
                      Saved allergy information is retained. Select a condition only if it applies.
                    </p>
                  )}
              </div>
            ))}
          </div>
          <TextAreaField
            label="Other health conditions"
            value={profile.other_health_conditions}
            onChange={(value) => update("other_health_conditions", value)}
            maxLength={300}
          />
        </Disclosure>
        <Disclosure
          title="Allergies and sensitivities"
          detail={`${(profile.sensitivities || []).filter((item) => item !== "none").length} selected`}
        >
          <MultiSelect
            label="Allergies and sensitivities"
            options={SENSITIVITY_OPTIONS}
            values={profile.sensitivities || []}
            onChange={(values) => update("sensitivities", values)}
          />
          <TextAreaField
            label="Other allergies or sensitivities"
            value={profile.other_sensitivities}
            onChange={(value) => update("other_sensitivities", value)}
            maxLength={300}
          />
        </Disclosure>
        <Disclosure
          title="Symptoms and reactions"
          detail={`${(profile.symptoms || []).filter((item) => item !== "none").length} selected`}
        >
          <MultiSelect
            label="Symptoms or reactions"
            options={SYMPTOM_OPTIONS}
            values={profile.symptoms || []}
            onChange={(values) => update("symptoms", values)}
          />
          <TextAreaField
            label="Other symptoms"
            value={profile.other_symptoms}
            onChange={(value) => update("other_symptoms", value)}
            maxLength={300}
          />
          <div className="profile-form-grid">
            <SelectField
              label="Frequency"
              value={profile.symptom_frequency}
              onChange={(value) => update("symptom_frequency", value)}
              options={[
                ["rarely", "Rarely"], ["sometimes", "Sometimes"],
                ["often", "Often"], ["varies", "It varies"],
              ]}
            />
            <SelectField
              label="Severity"
              value={profile.symptom_severity}
              onChange={(value) => update("symptom_severity", value)}
              options={[
                ["mild", "Mild"], ["moderate", "Moderate"],
                ["severe", "Severe"], ["varies", "It varies"],
              ]}
            />
            <SelectField
              label="Where noticed"
              value={profile.symptom_context}
              onChange={(value) => update("symptom_context", value)}
              options={[
                ["indoors", "Indoors"], ["outdoors", "Outdoors"],
                ["both", "Both"], ["unknown", "Not sure"],
              ]}
            />
            <TextField
              label="AQI during reaction"
              type="number"
              value={profile.reaction_aqi}
              onChange={(value) => update("reaction_aqi", value === "" ? null : Number(value))}
              min="0"
              max="500"
              step="1"
            />
          </div>
          <TextAreaField
            label="Triggers noticed"
            value={profile.symptom_triggers}
            onChange={(value) => update("symptom_triggers", value)}
            maxLength={500}
          />
          <TextAreaField
            label="Previous reactions in polluted environments"
            value={profile.previous_reactions}
            onChange={(value) => update("previous_reactions", value)}
            maxLength={1000}
          />
        </Disclosure>
        <Disclosure title="Medications and precautions">
          <TextAreaField
            label="Medications"
            value={(profile.medications || []).join(", ")}
            onChange={(value) =>
              update(
                "medications",
                value.split(/[,\n]/).map((item) => item.trim()).filter(Boolean).slice(0, 20)
              )
            }
            maxLength={1000}
            placeholder="For example: inhaler, allergy medication"
          />
          <TextAreaField
            label="Clinician-advised precautions"
            value={profile.health_precautions}
            onChange={(value) => update("health_precautions", value)}
            maxLength={1000}
          />
          <TextAreaField
            label="Activity restrictions"
            value={profile.activity_restrictions}
            onChange={(value) => update("activity_restrictions", value)}
            maxLength={500}
          />
        </Disclosure>
        <TextAreaField
          label="Other respiratory sensitivity"
          value={profile.other_respiratory_sensitivity}
          onChange={(value) =>
            update("other_respiratory_sensitivity", value)
          }
          maxLength={200}
        />
        <Disclosure title="Guidance preferences">
          <div className="profile-form-grid">
            <SelectField
              label="Alert frequency"
              value={profile.preferences?.alert_frequency}
              onChange={(value) =>
                update("preferences", { ...profile.preferences, alert_frequency: value })
              }
              options={[
                ["high", "More frequent"], ["standard", "Standard"],
                ["low", "Only important alerts"], ["off", "Turn off personal suggestions"],
              ]}
            />
            <SelectField
              label="Explanation style"
              value={profile.preferences?.explanation_style}
              onChange={(value) =>
                update("preferences", { ...profile.preferences, explanation_style: value })
              }
              options={[
                ["brief", "Brief"], ["detailed", "Detailed"], ["simple", "Simple language"],
              ]}
            />
          </div>
          <MultiSelect
            label="Useful recommendations"
            options={[
              ["activity_timing", "Activity timing"],
              ["exposure_reduction", "Reducing exposure"],
              ["commute", "Commute guidance"],
              ["symptom_awareness", "Symptom awareness"],
              ["forecast", "Forecasts"],
              ["brief_explanations", "Brief explanations"],
            ]}
            values={profile.preferences?.recommendation_preferences || []}
            onChange={(values) =>
              update("preferences", {
                ...profile.preferences,
                recommendation_preferences: values,
              })
            }
          />
          <MultiSelect
            label="Preferred exercise times"
            options={[
              ["morning", "Morning"], ["afternoon", "Afternoon"],
              ["evening", "Evening"], ["no_preference", "No preference"],
            ]}
            values={profile.preferences?.preferred_exercise_times || []}
            onChange={(values) =>
              update("preferences", {
                ...profile.preferences,
                preferred_exercise_times: values,
              })
            }
          />
        </Disclosure>
        <FamilyProfilesEditor
          profiles={profile.family_profiles || []}
          update={update}
        />
      </div>
    );
  }

  if (section === "routine") {
    return (
      <div className="profile-section-stack">
        <p className="profile-privacy-note">
          Optional details help tailor activity windows.
        </p>
        <div className="profile-form-grid">
          <SelectField
            label="Work environment"
            value={profile.occupation}
            onChange={(value) => update("occupation", value)}
            options={[
              ["indoor", "Mostly indoors"], ["outdoor", "Mostly outdoors"],
              ["mixed", "Mixed indoor and outdoor"], ["prefer_not_to_say", "Prefer not to say"],
            ]}
          />
          <TextField
            label="Occupation or daily role"
            value={profile.occupation_title}
            onChange={(value) => update("occupation_title", value)}
            maxLength={100}
            placeholder="Student, office worker, outdoor worker..."
          />
          <SelectField
            label="Usual activity level"
            value={profile.activity_level}
            onChange={(value) => update("activity_level", value)}
            options={[
              ["low", "Mostly light activity"],
              ["moderate", "A mix of light and moderate activity"],
              ["high", "Frequent vigorous activity"],
            ]}
          />
          <TextField
            label="Usual wake-up time"
            type="time"
            value={profile.usual_wake_time}
            onChange={(value) => update("usual_wake_time", value)}
          />
          <TextField
            label="Usual sleep time"
            type="time"
            value={profile.usual_sleep_time}
            onChange={(value) => update("usual_sleep_time", value)}
          />
          <TextField
            label="Outdoor exercise and activity (min/day)"
            placeholder="Actual outdoor exercise or physical activity"
            type="number"
            value={profile.outdoor_exposure_minutes}
            onChange={(value) => update("outdoor_exposure_minutes", value === "" ? null : Number(value))}
            min="0"
            max="1440"
          />
          <TextField
            label="Total time outdoors (hours/day)"
            placeholder="Including commuting, walking and other outdoor time"
            type="number"
            value={profile.exposure_hours}
            onChange={(value) => update("exposure_hours", value === "" ? null : Number(value))}
            min="0"
            max="24"
            step="0.5"
          />
        </div>
        <Disclosure
          title="Commute details"
          detail={
            profile.commute_type ||
            profile.commute_minutes != null ||
            profile.commute_times
              ? "Saved"
              : undefined
          }
        >
          <div className="profile-form-grid">
            <SelectField
              label="Commute method"
              value={profile.commute_type}
              onChange={(value) => update("commute_type", value)}
              options={[
                ["none", "No regular commute"], ["walking", "Walking"],
                ["cycling", "Cycling"], ["public_transport", "Public transport"],
                ["car", "Car or taxi"], ["mixed", "Mixed"], ["other", "Other"],
              ]}
            />
            <TextField
              label="Commute duration (min/day)"
              type="number"
              value={profile.commute_minutes}
              onChange={(value) => update("commute_minutes", value === "" ? null : Number(value))}
              min="0"
              max="180"
            />
            <TextField
              label="Usual commute times"
              value={profile.commute_times}
              onChange={(value) => update("commute_times", value)}
              maxLength={100}
              placeholder="For example: 8:00–9:00 AM"
            />
          </div>
        </Disclosure>
        <Disclosure
          title="Exercise and outdoor preferences"
          detail={
            profile.outdoor_activities?.length || profile.exercise_times?.length
              ? `${(profile.outdoor_activities || []).length + (profile.exercise_times || []).length} selected`
              : undefined
          }
        >
          <MultiSelect
            label="Exercise and outdoor activities"
            options={[
              ["walking", "Walking"], ["running", "Running"],
              ["cycling", "Cycling"], ["gym", "Gym"], ["yoga", "Yoga"],
              ["sports", "Sports"], ["gardening", "Gardening"], ["other", "Other"],
            ]}
            values={profile.outdoor_activities || []}
            onChange={(values) => update("outdoor_activities", values)}
          />
          <MultiSelect
            label="Preferred exercise times"
            options={[
              ["morning", "Morning"], ["afternoon", "Afternoon"],
              ["evening", "Evening"], ["no_preference", "No preference"],
            ]}
            values={profile.exercise_times || []}
            onChange={(values) => update("exercise_times", values)}
          />
        </Disclosure>
      </div>
    );
  }

  if (section === "places") {
    const locations = profile.locations || [];
    const setLocation = (index, key, value) => {
      update("locations", locations.map((item, current) =>
        current === index ? { ...item, [key]: value } : item
      ));
    };
    return (
      <div className="profile-section-stack">
        <p className="profile-privacy-note">
          General areas are enough; exact addresses are optional.
        </p>
        {locations.length ? (
          <div className="profile-saved-locations">
            {locations.map((location, index) => (
            <details className="profile-place-card" key={location.id || index}>
              <summary>
                <span>{location.name || `Place ${index + 1}`}</span>
                <small>{location.type?.replace(/_/g, " ") || "Set place type"}</small>
              </summary>
              <div className="profile-place-fields">
                <SelectField
                  label="Place type"
                  value={location.type}
                  onChange={(value) => setLocation(index, "type", value)}
                  options={[
                    ["home", "Home"], ["workplace", "Workplace"],
                    ["college", "College"], ["park", "Park or exercise location"],
                    ["frequently_visited", "Frequently visited"], ["other", "Other"],
                  ]}
                />
                <TextField
                  label="City or general area"
                  value={location.name}
                  onChange={(value) => setLocation(index, "name", value)}
                  maxLength={120}
                />
                <button
                  type="button"
                  className="button-quiet"
                  onClick={() => update("locations", locations.filter((_, current) => current !== index))}
                >
                  Remove place
                </button>
              </div>
            </details>
            ))}
          </div>
        ) : (
          <p className="profile-empty-state">No places added.</p>
        )}
        <button
          type="button"
          className="btn-secondary"
          disabled={locations.length >= 20}
          onClick={() => update("locations", [
            ...locations,
            { id: `place-${Date.now()}`, type: "home", name: "" },
          ])}
        >
          Add a place
        </button>
      </div>
    );
  }

  if (section === "indoor") {
    return (
      <div className="profile-section-stack">
        <p className="profile-privacy-note">
          For cooking and smoke-source tracking, use the household exposure page.
        </p>
        <div className="profile-form-grid">
          <SelectField
            label="Home ventilation"
            value={profile.environment?.ventilation}
            onChange={(value) => update("environment", { ...profile.environment, ventilation: value })}
            options={[
              ["good", "Good"], ["limited", "Limited"], ["unknown", "Not sure"],
            ]}
          />
          <SelectField
            label="Windows usually"
            value={profile.environment?.windows}
            onChange={(value) => update("environment", { ...profile.environment, windows: value })}
            options={[
              ["usually_open", "Usually open"], ["usually_closed", "Usually closed"],
              ["varies", "Varies"], ["unknown", "Not sure"],
            ]}
          />
          <SelectField
            label="Air conditioning"
            value={profile.environment?.air_conditioning}
            onChange={(value) => update("environment", { ...profile.environment, air_conditioning: value })}
            options={[
              ["yes", "Available"], ["no", "Not available"], ["unknown", "Not sure"],
            ]}
          />
        </div>
        <Disclosure title="Work or study environment">
          <SelectField
            label="Work or study environment"
            value={profile.environment?.work_environment}
            onChange={(value) => update("environment", { ...profile.environment, work_environment: value })}
            options={[
              ["indoors", "Indoors"], ["outdoors", "Outdoors"],
              ["mixed", "Mixed"], ["unknown", "Not sure"],
            ]}
          />
        </Disclosure>
        <Disclosure title="Protection and equipment">
          <div className="profile-form-grid">
            <SelectField
              label="N95 mask use"
              value={profile.protection?.n95_usage}
              onChange={(value) =>
                update("protection", {
                  ...profile.protection,
                  n95_usage: value,
                })
              }
              options={[
                ["regularly", "Regularly"],
                ["sometimes", "Sometimes"],
                ["never", "Never"],
                ["unknown", "Not sure"],
              ]}
            />
            <SelectField
              label="Air purifier"
              value={profile.protection?.air_purifier}
              onChange={(value) =>
                update("protection", {
                  ...profile.protection,
                  air_purifier: value,
                })
              }
              options={[
                ["yes", "Available"], ["no", "Not available"],
                ["unknown", "Not sure"],
              ]}
            />
            <SelectField
              label="Kitchen exhaust"
              value={profile.protection?.kitchen_exhaust}
              onChange={(value) =>
                update("protection", {
                  ...profile.protection,
                  kitchen_exhaust: value,
                })
              }
              options={[
                ["yes", "Available"], ["no", "Not available"],
                ["unknown", "Not sure"],
              ]}
            />
          </div>
          <TextAreaField
            label="Other equipment"
            value={profile.protection?.other_equipment}
            onChange={(value) =>
              update("protection", {
                ...profile.protection,
                other_equipment: value,
              })
            }
            maxLength={300}
          />
        </Disclosure>
        <Link className="button-quiet profile-household-link" to="/household-exposure">
          Manage household sources and activity tracker
        </Link>
      </div>
    );
  }

  return null;
}

export default function HealthProfile() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const {
    healthProfile: savedProfile,
    healthProfileLoading,
    healthProfileError,
    profileCompletion,
    saveHealthProfile,
    selectedLocation,
  } = useUserPreferences();
  const [baseProfile, setBaseProfile] = useState(() => getProfileDraft(savedProfile || {}));
  const [draftProfile, setDraftProfile] = useState(() => getProfileDraft(savedProfile || {}));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");
  const [riskResult, setRiskResult] = useState(null);
  const [riskResultLocationKey, setRiskResultLocationKey] = useState("");
  const [riskLoading, setRiskLoading] = useState(false);
  const riskRequestId = useRef(0);
  const profileSaveInFlight = useRef(false);
  const hashSection = location.hash.startsWith("#health-profile-tab-")
    ? location.hash.slice("#health-profile-tab-".length)
    : "";
  const activeSection = PROFILE_SECTIONS.some(({ id }) => id === hashSection)
    ? hashSection
    : "personal";
  const selectedLocationKey =
    `${selectedLocation.latitude},${selectedLocation.longitude}`;
  const currentRiskResult =
    riskResultLocationKey === selectedLocationKey ? riskResult : null;

  useEffect(() => {
    riskRequestId.current += 1;
  }, [selectedLocation.latitude, selectedLocation.longitude]);

  useEffect(() => {
    if (!PROFILE_SECTIONS.some(({ id }) => id === hashSection)) return;
    const panel = document.getElementById(`profile-panel-${hashSection}`);
    if (!panel) return;
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
    panel.focus({ preventScroll: true });
  }, [hashSection]);

  const completion = Number.isFinite(profileCompletion?.optional_completion_percent)
    ? profileCompletion.optional_completion_percent
    : null;
  const update = (key, value) => {
    setDraftProfile((current) => ({ ...current, [key]: value }));
    setSavedMessage("");
    setError("");
  };

  const selectSection = (section) => {
    setError("");
    setSavedMessage("");
    navigate(
      {
        pathname: location.pathname,
        search: location.search,
        hash: `#health-profile-tab-${section}`,
      },
      { replace: true }
    );
    if (activeSection === section) {
      window.requestAnimationFrame(() => {
        const panel = document.getElementById(`profile-panel-${section}`);
        if (!panel) return;
        panel.scrollIntoView({ behavior: "smooth", block: "start" });
        panel.focus({ preventScroll: true });
      });
    }
  };

  const saveSection = async (section, values = draftProfile) => {
    if (profileSaveInFlight.current) return;
    profileSaveInFlight.current = true;
    setSaving(true);
    setError("");
    setSavedMessage("");
    try {
      const payload = { ...baseProfile };
      const clearFields = [];
      SECTION_FIELDS[section].forEach((field) => {
        if (Object.prototype.hasOwnProperty.call(values, field)) {
          if (values[field] === undefined || values[field] === null || values[field] === "") {
            delete payload[field];
            clearFields.push(field);
          } else {
            payload[field] = ["environment", "protection", "preferences"].includes(field)
              ? omitEmptyObjectOptions(values[field])
              : values[field];
          }
        }
      });
      if (section === "personal" && clearFields.includes("exact_age")) {
        delete payload.age_group;
        if (!clearFields.includes("age_group")) clearFields.push("age_group");
      }

      if (section === "personal") {
        if (!values.full_name?.trim()) {
          throw new Error("Enter your full name.");
        }
        if (!Number.isInteger(values.exact_age) || values.exact_age < 1 || values.exact_age > 120) {
          throw new Error("Enter your exact age from 1 to 120.");
        }
        if (
          !values.main_location?.name ||
          !Number.isFinite(values.main_location.latitude) ||
          !Number.isFinite(values.main_location.longitude)
        ) {
          throw new Error("Search for and select your main location.");
        }
      }

      if (section === "personal" && values.exact_age != null) {
        if (!Number.isInteger(values.exact_age) || values.exact_age < 1 || values.exact_age > 120) {
          throw new Error("Enter an exact age from 1 to 120.");
        }
        payload.age_group = getAgeGroup(values.exact_age);
      }

      if (section === "health") {
        if (
          (values.family_profiles || []).some((member) =>
            !member.name?.trim() ||
            !["child", "parent", "grandparent", "other"].includes(member.relationship) ||
            !Number.isInteger(member.exact_age) ||
            member.exact_age < 1 ||
            member.exact_age > 120
          )
        ) {
          throw new Error(
            "Complete each household member's name, relationship and exact age, or remove that draft."
          );
        }
        const respiratory = values.health_conditions?.respiratory;
        if (Array.isArray(respiratory)) {
          payload.respiratory_conditions = respiratory;
          if (respiratory.includes("asthma")) {
            payload.respiratory_sensitivity = "asthma";
          } else if (
            respiratory.includes("allergic_rhinitis") ||
            respiratory.includes("sinusitis")
          ) {
            payload.respiratory_sensitivity = "allergies";
          } else if (respiratory.includes("none")) {
            payload.respiratory_sensitivity = "none";
          } else {
            payload.respiratory_sensitivity = "unknown";
          }
        }
      }

      const saved = await saveHealthProfile(payload, clearFields);
      setBaseProfile(saved);
      setDraftProfile(getProfileDraft(saved));
      setSavedMessage("This section has been saved to your account.");
    } catch (requestError) {
      console.error("Could not save your health profile section:", requestError);
      setError(
        requestError.response?.data?.details ||
          requestError.response?.data?.error ||
          requestError.message ||
          "Could not save this section. Please try again."
      );
    } finally {
      profileSaveInFlight.current = false;
      setSaving(false);
    }
  };

  const clearSavedProfileFields = async (fields) => {
    if (profileSaveInFlight.current) {
      throw new Error("Wait for the current profile save to finish.");
    }
    profileSaveInFlight.current = true;
    setSaving(true);
    setError("");
    setSavedMessage("");
    try {
      const saved = await saveHealthProfile({}, fields);
      setBaseProfile(saved);
      setDraftProfile(getProfileDraft(saved));
      return saved;
    } finally {
      profileSaveInFlight.current = false;
      setSaving(false);
    }
  };

  const clearSection = async () => {
    const sectionLabel = PROFILE_SECTIONS.find((item) => item.id === activeSection)?.label || "this section";
    const clearFields = SECTION_FIELDS[activeSection].filter(
      (field) =>
        activeSection !== "personal" ||
        !["full_name", "exact_age", "age_group", "main_location"].includes(field)
    );
    if (!window.confirm(
      activeSection === "personal"
        ? "Clear saved optional personal details? Your full name, exact age and main location will be kept."
        : `Clear saved ${sectionLabel.toLowerCase()} information? Only this section will be cleared.`
    )) return;
    setError("");
    setSavedMessage("");
    try {
      await clearSavedProfileFields(clearFields);
      setSavedMessage(
        activeSection === "personal"
          ? "Optional personal details were cleared."
          : `${sectionLabel} information was cleared.`
      );
    } catch (requestError) {
      console.error("Could not clear the health profile section:", requestError);
      setError(
        requestError.response?.data?.details ||
          requestError.response?.data?.error ||
          requestError.message ||
          `Could not clear ${sectionLabel.toLowerCase()} information. Please try again.`
      );
    }
  };

  const assessRisk = async () => {
    if (JSON.stringify(draftProfile) !== JSON.stringify(baseProfile)) {
      setError("Save your profile changes before viewing current guidance.");
      return;
    }
    const requestId = ++riskRequestId.current;
    const locationKey = selectedLocationKey;
    setRiskLoading(true);
    setError("");
    try {
      const response = await calculateHealthRisk(selectedLocation);
      if (requestId === riskRequestId.current) {
        setRiskResult(response.data);
        setRiskResultLocationKey(locationKey);
      }
    } catch (requestError) {
      if (requestId !== riskRequestId.current) return;
      console.error("Could not calculate the health guidance estimate:", requestError);
      setError(
        requestError.response?.data?.error ||
          "Could not calculate the estimate. Please try again."
      );
    } finally {
      if (requestId === riskRequestId.current) setRiskLoading(false);
    }
  };

  if (healthProfileLoading) {
    return <p>Loading your saved health profile...</p>;
  }

  return (
    <>
    <section className="health-profile">
      <div className="health-profile-header">
        <div>
          <h2>Health Profile</h2>
          <p>Optional details personalize your guidance.</p>
        </div>
        <div
          className="profile-completion"
          role="progressbar"
          aria-label="Optional profile details completed"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={completion ?? undefined}
          aria-valuetext={completion === null ? "Completion status unavailable" : `${completion}% complete`}
        >
          <strong>{completion === null ? "--" : `${completion}%`}</strong>
          <span>optional details</span>
        </div>
      </div>
      <div className="profile-essential-status" role="status">
        {!profileCompletion ? (
          <strong>Profile completion status unavailable.</strong>
        ) : (
          <strong>
            Essential details:{" "}
            {profileCompletion.essential_complete ? "Complete" : "Incomplete"}
          </strong>
        )}
        {profileCompletion && !profileCompletion.essential_complete &&
          profileCompletion.essential_missing?.length > 0 && (
          <span>
            Add {profileCompletion.essential_missing.join(", ")}.
          </span>
        )}
        {profileCompletion && <small>Health details are optional.</small>}
      </div>

      {healthProfileError && (
        <p className="health-error" role="alert">
          {healthProfileError} You can still update and save your profile.
        </p>
      )}

      <div className="profile-section-tabs" role="tablist" aria-label="Profile sections">
        {PROFILE_SECTIONS.map(({ id, label }) => (
          <button
            type="button"
            role="tab"
            id={`health-profile-tab-${id}`}
            aria-selected={activeSection === id}
            aria-controls={`profile-panel-${id}`}
            className={activeSection === id ? "active" : ""}
            key={id}
            onClick={() => selectSection(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <section
        id={`profile-panel-${activeSection}`}
        className="profile-section-panel"
        role="tabpanel"
        tabIndex="-1"
        aria-labelledby={`health-profile-tab-${activeSection}`}
      >
        <ProfileSection
          section={activeSection}
          profile={draftProfile}
          update={update}
          user={user}
        />
        {!SECTION_FIELDS[activeSection].some((field) => isPresent(baseProfile[field])) && (
          <p className="profile-section-empty-state" role="status">
            No saved information in this section yet.
          </p>
        )}

        {activeSection === "health" && (
          <div className="profile-risk-assessment">
            <h3>Current Air-Quality Guidance</h3>
            <p>Uses outdoor AQI and your profile—not an indoor reading or diagnosis.</p>
            <button
              type="button"
              className="btn-secondary"
              onClick={assessRisk}
              disabled={riskLoading}
            >
              {riskLoading ? "Preparing guidance..." : "View current guidance"}
            </button>
            {currentRiskResult && (
              <div className="profile-risk-result">
                <p>
                  Current AQI in {[currentRiskResult.city, currentRiskResult.admin1, currentRiskResult.country]
                    .filter(Boolean)
                    .join(", ")}:{" "}
                  <strong>{currentRiskResult.current_aqi}</strong>
                </p>
                <p>
                  {currentRiskResult.data_source} ·{" "}
                  {currentRiskResult.timestamp
                    ? new Date(currentRiskResult.timestamp).toLocaleString()
                    : "Update time unavailable"}
                </p>
                <p>{currentRiskResult.measurement_basis}</p>
                <h4>{currentRiskResult.health_guidance.aqi_category} outdoor AQI guidance</h4>
                {currentRiskResult.health_guidance.guidance_type === "general" && (
                  <p>
                    General guidance is shown because essential personal
                    information is incomplete.
                  </p>
                )}
                {currentRiskResult.health_guidance.reasons.map((item, index) => (
                  <p key={`reason-${index}`}>{item}</p>
                ))}
                <ul>
                  {currentRiskResult.health_guidance.precautions.map((item, index) => (
                    <li key={`${item}-${index}`}>{item}</li>
                  ))}
                </ul>
                <p>{currentRiskResult.health_guidance.note}</p>
              </div>
            )}
          </div>
        )}
      </section>

      {error && <p className="health-error" role="alert">{error}</p>}
      {savedMessage && <p className="profile-saved-message" role="status">{savedMessage}</p>}

      <div className="profile-section-actions">
        <button
          type="button"
          className="button-primary"
          onClick={() => saveSection(activeSection)}
          disabled={saving}
        >
          {saving ? "Saving..." : `Save ${PROFILE_SECTIONS.find((item) => item.id === activeSection)?.label}`}
        </button>
        {activeSection === "personal" ? (
          <button
            type="button"
            className="profile-clear-section-button"
            onClick={clearSection}
            disabled={saving}
          >
            {saving ? "Clearing..." : "Clear Optional Details"}
          </button>
        ) : (
          <button
            type="button"
            className="profile-clear-section-button"
            onClick={clearSection}
            disabled={saving}
          >
            {saving ? "Clearing..." : "Clear Section"}
          </button>
        )}
      </div>
    </section>
    <SavedProfileInformation
      profile={savedProfile || {}}
      onEditProfileSection={selectSection}
      onClearProfileFields={clearSavedProfileFields}
      profileSaving={saving}
    />
    </>
  );
}
