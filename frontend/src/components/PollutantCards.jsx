import { Wind, Cloud, Factory, Droplets, Flame, Sun } from "lucide-react";
import {
  formatMeasuredValue,
  getSeverityMeta,
  POLLUTANT_PROFILES,
} from "../utils/pollutantAssessment";

function PollutantCards({
  pollutants = {},
  pollutantAssessments = {},
  relevantPollutants = [],
}) {
  const items = [
    {
      key: "pm2_5",
      name: "PM2.5",
      fullName: "Fine particulate matter",
      value: pollutants.pm2_5,
      unit: "µg/m³",
      icon: Wind,
      description: "Fine particles that can travel deep into the lungs.",
      healthInfo:
        "Fine particulate matter may irritate airways. People with heart or lung conditions may be more sensitive to elevated levels.",
    },
    {
      key: "pm10",
      name: "PM10",
      fullName: "Coarse particulate matter",
      value: pollutants.pm10,
      unit: "µg/m³",
      icon: Cloud,
      description: "Dust and particles that can enter the upper airways.",
      healthInfo:
        "Coarse particles may irritate the nose, throat, and airways, especially during prolonged outdoor exposure.",
    },
    {
      key: "carbon_monoxide",
      name: "CO",
      fullName: "Carbon monoxide",
      value: pollutants.carbon_monoxide,
      unit: "µg/m³",
      icon: Factory,
      description: "A gas produced by incomplete fuel combustion.",
      healthInfo:
        "High carbon-monoxide exposure can reduce oxygen delivery in the body. Indoor combustion sources require particular care.",
    },
    {
      key: "nitrogen_dioxide",
      name: "NO₂",
      fullName: "Nitrogen dioxide",
      value: pollutants.nitrogen_dioxide,
      unit: "µg/m³",
      icon: Droplets,
      description: "A gas commonly associated with traffic and fuel burning.",
      healthInfo:
        "Nitrogen dioxide can irritate airways. Traffic and other combustion sources are common outdoor contributors.",
    },
    {
      key: "sulphur_dioxide",
      name: "SO₂",
      fullName: "Sulphur dioxide",
      value: pollutants.sulphur_dioxide,
      unit: "µg/m³",
      icon: Flame,
      description: "A gas from burning sulfur-containing fuels.",
      healthInfo:
        "Sulphur dioxide can irritate the eyes and breathing passages, and may be more concerning for people with asthma.",
    },
    {
      key: "ozone",
      name: "O₃",
      fullName: "Ground-level ozone",
      value: pollutants.ozone,
      unit: "µg/m³",
      icon: Sun,
      description: "A pollutant that forms near the ground in sunlight.",
      healthInfo:
        "Ground-level ozone can irritate the lungs, particularly during outdoor exertion. It is formed from other pollutants in sunlight.",
    },
  ];

  return (
    <div className="pollutant-grid" aria-label="Current pollutant concentrations">
      {items.map((item) => {
        const Icon = item.icon;
        const assessment = pollutantAssessments[item.key];
        const level = assessment?.level || "Assessment unavailable";
        const severityMeta = getSeverityMeta(level);
        const profile = POLLUTANT_PROFILES[item.key];
        const isRelevant = relevantPollutants.includes(item.key);
        const measuredValue = assessment?.measured_value ?? item.value;
        const personalizedNote =
          isRelevant
            ? "Your saved health profile indicates this pollutant may be more relevant to you."
            : "";

        return (
          <div className="pollutant-card pollutant-card-compact" key={item.name}>
            <Icon className="pollutant-card-icon" size={22} />
            <div className="pollutant-card-reading">
              <p className="pollutant-name">{item.name}</p>
              <span className="pollutant-full-name">{item.fullName}</span>
              {isRelevant && (
                <span className="pollutant-profile-relevance">
                  Relevant to saved profile
                </span>
              )}
              <h3>
                {formatMeasuredValue(measuredValue)} <small>{assessment?.unit || profile.unit}</small>
              </h3>
              <div
                className="pollutant-severity"
                style={{ background: severityMeta.background, color: severityMeta.color }}
                role="status"
              >
                <strong>{level}</strong>
              </div>
              <div className="pollutant-severity-track" aria-hidden="true">
                <span
                  style={{
                    width: `${severityMeta.progress}%`,
                    background: severityMeta.color,
                  }}
                />
              </div>
              <p className="pollutant-description">
                {assessment?.description || item.description}
              </p>
              {personalizedNote && (
                <p className="pollutant-personal-note">{personalizedNote}</p>
              )}
              <details className="pollutant-more">
                <summary>Health and precautions</summary>
                <p>{assessment?.health_implications || item.healthInfo}</p>
                {assessment?.recommendation && (
                  <p><strong>Practical step:</strong> {assessment.recommendation}</p>
                )}
                {assessment?.reason && (
                  <p>{assessment.reason}</p>
                )}
                {assessment?.standard && (
                  <p><strong>Reference:</strong> {assessment.standard}</p>
                )}
              </details>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default PollutantCards;
