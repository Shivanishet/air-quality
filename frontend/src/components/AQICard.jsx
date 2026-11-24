import { getAqiMeta } from "../utils/aqi";
import AQIBadge from "./ui/AQIBadge";

function AQICard({ aqi, category, healthMessage, recommendation }) {
  const meta = getAqiMeta(aqi);

  return (
    <div
      className="aqi-card"
      style={{
        background: `linear-gradient(120deg, ${meta.color}, ${meta.ring})`,
      }}
    >
      <div>
        <p className="card-label">Current Air Quality Index</p>
        <h1>{aqi ?? "--"}</h1>
        <AQIBadge aqi={aqi} category={category ?? meta.label} />
        {healthMessage && (
          <p style={{ marginTop: 14, maxWidth: 560, opacity: 0.95 }}>
            {healthMessage}
          </p>
        )}
        {recommendation && (
          <p style={{ marginTop: 8, maxWidth: 560, opacity: 0.88, fontSize: 14 }}>
            {recommendation}
          </p>
        )}
      </div>

      <div className="aqi-indicator">
        <span>AQI</span>
        <strong>{aqi ?? "--"}</strong>
      </div>
    </div>
  );
}

export default AQICard;
