import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useUserPreferences } from "../contexts/user-preferences-context";
import { getAgeGroup } from "../utils/profile";
import ProfileLocationPicker from "./ProfileLocationPicker";

const OPTIONAL_RESPIRATORY_CONDITIONS = [
  ["asthma", "Asthma"],
  ["copd", "COPD"],
  ["allergies", "Allergies"],
  ["chronic_bronchitis", "Chronic bronchitis"],
  ["other", "Other respiratory condition"],
];

export default function ProfileCompletionPrompt({ user }) {
  const navigate = useNavigate();
  const {
    healthProfile,
    completeProfileOnboarding,
    dismissProfileCompletion,
  } = useUserPreferences();
  const [fullName, setFullName] = useState(
    healthProfile?.full_name || user?.name || ""
  );
  const [exactAge, setExactAge] = useState(
    healthProfile?.exact_age == null ? "" : String(healthProfile.exact_age)
  );
  const [location, setLocation] = useState(
    healthProfile?.main_location || null
  );
  const [conditions, setConditions] = useState(
    healthProfile?.health_conditions?.respiratory || []
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [locallyDismissed, setLocallyDismissed] = useState(false);
  const actionInFlight = useRef(false);

  const toggleCondition = (value) => {
    setConditions((current) => {
      if (value === "none") {
        return current.includes("none") ? [] : ["none"];
      }
      const withoutNone = current.filter((item) => item !== "none");
      return withoutNone.includes(value)
        ? withoutNone.filter((item) => item !== value)
        : [...withoutNone, value];
    });
  };

  const skip = async () => {
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setLocallyDismissed(true);
    setSaving(true);
    setError("");
    try {
      await dismissProfileCompletion();
    } catch (requestError) {
      console.error("Could not save profile prompt preference:", requestError);
    } finally {
      actionInFlight.current = false;
      setSaving(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (actionInFlight.current) return;
    setError("");
    const age = Number(exactAge);
    if (!fullName.trim()) {
      setError("Enter your full name to continue.");
      return;
    }
    if (!Number.isInteger(age) || !getAgeGroup(age)) {
      setError("Enter your exact age as a whole number from 1 to 120.");
      return;
    }
    if (!location?.name || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)) {
      setError("Search for and select your main location.");
      return;
    }

    actionInFlight.current = true;
    setSaving(true);
    try {
      await completeProfileOnboarding({
        ...healthProfile,
        full_name: fullName.trim(),
        exact_age: age,
        age_group: getAgeGroup(age),
        main_location: location,
        health_conditions: {
          ...healthProfile?.health_conditions,
          respiratory: conditions,
        },
      });
      navigate("/profile", { replace: true });
      try {
        await dismissProfileCompletion();
      } catch (dismissError) {
        console.error(
          "Could not save profile prompt preference after completing onboarding:",
          dismissError
        );
      }
    } catch (requestError) {
      console.error("Could not save profile completion details:", requestError);
      setError(
        requestError.response?.data?.error ||
          requestError.message ||
          "Could not save your details. Please try again."
      );
    } finally {
      actionInFlight.current = false;
      setSaving(false);
    }
  };

  if (locallyDismissed) return null;

  return (
    <div className="profile-prompt-backdrop">
      <section
        className="profile-prompt"
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-prompt-title"
        aria-describedby="profile-prompt-description"
      >
        <div className="profile-prompt-header">
          <p className="eyebrow">Personalize Your Guidance</p>
          <h2 id="profile-prompt-title">A Little About You</h2>
          <p id="profile-prompt-description">
            Your age and location help us tailor air-quality guidance. Health
            information is optional and used only for relevant recommendations.
          </p>
        </div>

        <form className="profile-prompt-form" onSubmit={submit}>
          <div className="health-form-group">
            <label htmlFor="prompt-full-name">Full name <span>Required</span></label>
            <input
              autoFocus
              id="prompt-full-name"
              type="text"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              maxLength={100}
              autoComplete="name"
              required
            />
          </div>
          <div className="health-form-group">
            <label htmlFor="prompt-exact-age">Exact age <span>Required</span></label>
            <input
              id="prompt-exact-age"
              type="number"
              min="1"
              max="120"
              step="1"
              value={exactAge}
              onChange={(event) => setExactAge(event.target.value)}
              autoComplete="off"
              required
            />
          </div>
          <ProfileLocationPicker
            idPrefix="prompt"
            value={location}
            onSelect={setLocation}
            required
          />

          <fieldset className="profile-prompt-conditions">
            <legend>Respiratory conditions <span>Optional</span></legend>
            <div className="profile-option-grid">
              {[
                ["none", "None"],
                ...OPTIONAL_RESPIRATORY_CONDITIONS,
              ].map(([value, label]) => (
                <label key={value} className="profile-check-option">
                  <input
                    type="checkbox"
                    checked={conditions.includes(value)}
                    onChange={() => toggleCondition(value)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {error && <p className="health-error" role="alert">{error}</p>}

          <div className="profile-prompt-actions">
            <button type="button" className="btn-secondary" onClick={skip} disabled={saving}>
              Skip for now
            </button>
            <button type="submit" className="button-primary" disabled={saving}>
              {saving ? "Saving..." : "Continue"}
            </button>
          </div>
          <small className="profile-prompt-privacy">
            You can edit or remove these details anytime from your Profile.
          </small>
        </form>
      </section>
    </div>
  );
}
