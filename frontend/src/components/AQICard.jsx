function AQICard({ aqi, category }) {
  return (
    <div className="aqi-card">
      <div>
        <p className="card-label">Current Air Quality Index</p>
        <h1>{aqi ?? "--"}</h1>
        <span className="aqi-category">{category ?? "Loading..."}</span>
      </div>

      <div className="aqi-indicator">
        <span>AQI</span>
        <strong>{aqi ?? "--"}</strong>
      </div>
    </div>
  );
}

export default AQICard;