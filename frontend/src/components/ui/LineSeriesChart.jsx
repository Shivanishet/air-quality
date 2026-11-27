function LineSeriesChart({
  data,
  xKey,
  series,
  formatX = (value) => String(value ?? ""),
  formatY = (value) => String(Math.round(value)),
  ariaLabel,
}) {
  const width = 800;
  const height = 300;
  const margin = { top: 16, right: 18, bottom: 42, left: 58 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const values = data.flatMap((item) =>
    series
      .map(({ dataKey }) => (item[dataKey] == null ? NaN : Number(item[dataKey])))
      .filter(Number.isFinite)
  );

  if (data.length === 0 || values.length === 0) return null;

  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const padding = rawMax === rawMin ? Math.max(Math.abs(rawMax) * 0.1, 1) : (rawMax - rawMin) * 0.1;
  const min = rawMin - padding;
  const max = rawMax + padding;
  const x = (index) =>
    margin.left + (data.length === 1 ? plotWidth / 2 : (index / (data.length - 1)) * plotWidth);
  const y = (value) => margin.top + ((max - value) / (max - min)) * plotHeight;
  const tickCount = Math.min(6, data.length);
  const xTicks = Array.from({ length: tickCount }, (_, index) =>
    tickCount === 1
      ? 0
      : Math.round((index * (data.length - 1)) / (tickCount - 1))
  );

  return (
    <div className="line-series-chart">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={ariaLabel}
        preserveAspectRatio="xMidYMid meet"
      >
        {Array.from({ length: 5 }, (_, index) => {
          const value = min + ((max - min) * index) / 4;
          const yPosition = y(value);
          return (
            <g key={index}>
              <line
                x1={margin.left}
                x2={width - margin.right}
                y1={yPosition}
                y2={yPosition}
                className="line-series-grid"
              />
              <text
                x={margin.left - 10}
                y={yPosition + 4}
                textAnchor="end"
                className="line-series-axis-label"
              >
                {formatY(value)}
              </text>
            </g>
          );
        })}
        <line
          x1={margin.left}
          x2={width - margin.right}
          y1={margin.top + plotHeight}
          y2={margin.top + plotHeight}
          className="line-series-axis"
        />
        {xTicks.map((index) => (
          <text
            key={index}
            x={x(index)}
            y={height - 12}
            textAnchor="middle"
            className="line-series-axis-label"
          >
            {formatX(data[index][xKey])}
          </text>
        ))}
        {series.map(({ dataKey, name, color, dash }) => {
          const points = data
            .map((item, index) => {
              const value = item[dataKey] == null ? NaN : Number(item[dataKey]);
              return Number.isFinite(value) ? `${x(index)},${y(value)}` : null;
            })
            .filter(Boolean)
            .join(" ");

          return (
            <polyline
              key={dataKey}
              points={points}
              fill="none"
              stroke={color}
              strokeWidth="3"
              strokeDasharray={dash}
              strokeLinejoin="round"
              strokeLinecap="round"
            >
              <title>{name}</title>
            </polyline>
          );
        })}
      </svg>
      <div className="line-series-legend" aria-hidden="true">
        {series.map(({ dataKey, name, color, dash }) => (
          <span key={dataKey}>
            <i style={{ borderColor: color, borderStyle: dash ? "dashed" : "solid" }} />
            {name}
          </span>
        ))}
      </div>
    </div>
  );
}

export default LineSeriesChart;
