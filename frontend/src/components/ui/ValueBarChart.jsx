function ValueBarChart({ data, ariaLabel, unit }) {
  const chartData = data.filter((item) => Number.isFinite(item.value));

  if (chartData.length === 0) return null;

  const maximum = Math.max(...chartData.map((item) => item.value), 0);

  return (
    <div className="value-bar-chart" role="list" aria-label={ariaLabel}>
      {chartData.map(({ label, value }) => (
        <div className="value-bar-row" key={label} role="listitem">
          <span className="value-bar-label">{label}</span>
          <div
            className="value-bar-track"
            role="meter"
            aria-label={`${label}: ${value.toFixed(2)} ${unit}`}
            aria-valuemin={0}
            aria-valuemax={maximum}
            aria-valuenow={value}
          >
            <span
              className="value-bar-fill"
              style={{ width: `${maximum > 0 ? (value / maximum) * 100 : 0}%` }}
            />
          </div>
          <strong className="value-bar-value">
            {value.toFixed(2)} {unit}
          </strong>
        </div>
      ))}
    </div>
  );
}

export default ValueBarChart;
