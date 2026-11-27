import { Wind, Cloud, Factory, Droplets, Flame, Sun } from "lucide-react";

function PollutantCards({ pollutants = {} }) {
  const items = [
    { name: "Fine particulate matter (PM2.5)", value: pollutants.pm2_5, unit: "µg/m³", icon: Wind },
    { name: "Coarse particulate matter (PM10)", value: pollutants.pm10, unit: "µg/m³", icon: Cloud },
    { name: "Carbon monoxide", value: pollutants.carbon_monoxide, unit: "µg/m³", icon: Factory },
    { name: "Nitrogen dioxide", value: pollutants.nitrogen_dioxide, unit: "µg/m³", icon: Droplets },
    { name: "Sulphur dioxide", value: pollutants.sulphur_dioxide, unit: "µg/m³", icon: Flame },
    { name: "Ozone", value: pollutants.ozone, unit: "µg/m³", icon: Sun },
  ];

  return (
    <div className="pollutant-grid">
      {items.map((item) => {
        const Icon = item.icon;

        return (
          <div className="pollutant-card pollutant-card-compact" key={item.name}>
            <Icon className="pollutant-card-icon" size={22} />
            <div className="pollutant-card-reading">
              <p>{item.name}</p>
              <h3>
                {item.value ?? "--"} <small>{item.unit}</small>
              </h3>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default PollutantCards;
