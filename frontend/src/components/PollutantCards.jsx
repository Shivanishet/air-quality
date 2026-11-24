import { Wind, Cloud, Factory, Droplets, Flame, Sun } from "lucide-react";

function PollutantCards({ pollutants = {} }) {
  const items = [
    { name: "PM2.5", value: pollutants.pm2_5, unit: "µg/m³", icon: Wind },
    { name: "PM10", value: pollutants.pm10, unit: "µg/m³", icon: Cloud },
    { name: "CO", value: pollutants.carbon_monoxide, unit: "µg/m³", icon: Factory },
    { name: "NO₂", value: pollutants.nitrogen_dioxide, unit: "µg/m³", icon: Droplets },
    { name: "SO₂", value: pollutants.sulphur_dioxide, unit: "µg/m³", icon: Flame },
    { name: "Ozone", value: pollutants.ozone, unit: "µg/m³", icon: Sun },
  ];

  return (
    <div className="pollutant-grid">
      {items.map((item) => {
        const Icon = item.icon;

        return (
          <div className="pollutant-card" key={item.name}>
            <Icon size={23} />
            <p>{item.name}</p>
            <h3>{item.value ?? "--"}</h3>
            <small>{item.unit}</small>
          </div>
        );
      })}
    </div>
  );
}

export default PollutantCards;
