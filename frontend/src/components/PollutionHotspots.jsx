
import { useMemo } from "react";

function getSeverity(aqi) {
  if (aqi <= 50) {
    return { label: "Good", className: "hotspot-good" };
  }

  if (aqi <= 100) {
    return { label: "Moderate", className: "hotspot-moderate" };
  }

  if (aqi <= 150) {
    return {
      label: "Unhealthy for Sensitive Groups",
      className: "hotspot-sensitive",
    };
  }

  if (aqi <= 200) {
    return { label: "Unhealthy", className: "hotspot-unhealthy" };
  }

  if (aqi <= 300) {
    return {
      label: "Very Unhealthy",
      className: "hotspot-very-unhealthy",
    };
  }

  return { label: "Hazardous", className: "hotspot-hazardous" };
}

export default function PollutionHotspots({ locations = [] }) {
  const rankedLocations = useMemo(() => {
    return locations
      .filter((item) => {
        const value = item.data?.us_aqi;

        return (
          value !== null &&
          value !== undefined &&
          value !== "" &&
          Number.isFinite(Number(value))
        );
      })
      .map((item) => ({
        key: item.key ?? item.data.city,
        city: item.data.city,
        aqi: Number(item.data.us_aqi),
      }))
      .sort((a, b) => b.aqi - a.aqi);
  }, [locations]);

  if (rankedLocations.length === 0) {
    return (
      <section className="pollution-hotspots">
        <h3>Pollution Hotspot Detection</h3>
        <p className="hotspot-description">
          Add cities to your comparison to identify pollution hotspots.
        </p>
      </section>
    );
  }

  const highest = rankedLocations[0];
  const lowest = rankedLocations[rankedLocations.length - 1];

  const average =
    rankedLocations.reduce((sum, item) => sum + item.aqi, 0) /
    rankedLocations.length;

  const difference = highest.aqi - lowest.aqi;
  const hotspotDeviation = highest.aqi - average;
  const hotspotDetected =
    rankedLocations.length > 1 && hotspotDeviation >= 25;

  const metrics = [
    {
      label: "Highest AQI",
      value: highest.aqi,
      detail: highest.city,
      severity: getSeverity(highest.aqi),
    },
    {
      label: "Lowest AQI",
      value: lowest.aqi,
      detail: lowest.city,
      severity: getSeverity(lowest.aqi),
    },
    {
      label: "Average AQI",
      value: average.toFixed(1),
      detail: `Across ${rankedLocations.length} selected cities`,
    },
    {
      label: "AQI Difference",
      value: difference,
      detail: "Highest minus lowest",
    },
  ];

  return (
    <section className="pollution-hotspots">
      <h3>Pollution Hotspot Detection</h3>

      <p className="hotspot-description">
        Locations are ranked using their latest retrieved AQI values.
        Higher AQI locations appear first.
      </p>

      <div className="hotspot-summary">
        {metrics.map((metric) => (
          <div className="hotspot-highlight" key={metric.label}>
            <span className="hotspot-metric-label">
              {metric.label}
            </span>

            <h2 className="hotspot-metric-value">
              {metric.value}
            </h2>

            <p className="hotspot-metric-detail">
              {metric.detail}
            </p>

            {metric.severity && (
              <span
                className={`hotspot-severity ${metric.severity.className}`}
              >
                {metric.severity.label}
              </span>
            )}
          </div>
        ))}
      </div>

      {hotspotDetected && (
        <div className="hotspot-warning">
          <strong>Pollution hotspot detected</strong>
          <p>
            {highest.city} has an AQI{" "}
            {Math.round(hotspotDeviation)} points above the average
            of the selected locations.
          </p>
        </div>
      )}

      <h4>Pollution ranking</h4>

      <div className="hotspot-ranking">
        {rankedLocations.map((location, index) => {
          const severity = getSeverity(location.aqi);

          return (
            <div className="hotspot-row" key={location.key}>
              <div className="hotspot-rank">#{index + 1}</div>

              <div className="hotspot-city">
                <strong>{location.city}</strong>
                <small>{severity.label}</small>
              </div>

              <div className="hotspot-aqi">
                <strong>{location.aqi}</strong>
                <span className={severity.className}>
                  {severity.label}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <p className="hotspot-disclaimer">
        Hotspots are identified only among the cities you selected.
        Results depend on available AQI data and do not represent
        a city-wide pollution survey.
      </p>
    </section>
  );
}
