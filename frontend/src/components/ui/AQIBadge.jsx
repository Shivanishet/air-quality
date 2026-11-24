import { getAqiMeta } from "../../utils/aqi";

function AQIBadge({ aqi, category }) {
  const meta = getAqiMeta(aqi);

  return (
    <span
      className="aqi-badge"
      style={{ background: meta.background, color: meta.color }}
    >
      {category || meta.label}
    </span>
  );
}

export default AQIBadge;
