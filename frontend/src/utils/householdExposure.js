export const HOUSEHOLD_FUEL_OPTIONS = [
  ["lpg", "LPG"],
  ["png", "PNG / natural gas"],
  ["electricity", "Electricity / induction"],
  ["firewood", "Firewood"],
  ["coal", "Coal"],
  ["charcoal", "Charcoal"],
  ["kerosene", "Kerosene"],
  ["other", "Other"],
];

export const HOUSEHOLD_SOURCE_OPTIONS = [
  ["mosquito_coil", "Mosquito coils"],
  ["incense", "Incense sticks / agarbatti"],
  ["camphor", "Camphor"],
  ["tobacco_smoke", "Cigarette or tobacco smoke"],
  ["candles", "Candles"],
  ["cleaning_chemicals", "Cleaning sprays and chemicals"],
  ["dust", "Dust"],
  ["mould", "Dampness and mould"],
  ["pet_dander", "Pet dander"],
  ["construction_dust", "Nearby construction dust"],
  ["other", "Other source"],
];

export const HOUSEHOLD_FREQUENCY_OPTIONS = [
  ["multiple_daily", "Multiple times daily"],
  ["daily", "Daily"],
  ["several_weekly", "Several times weekly"],
  ["weekly", "Weekly"],
  ["rarely", "Rarely"],
];

export const EMPTY_HOUSEHOLD_PROFILE = {
  cooking: {
    fuels: [],
    duration_minutes: null,
    frequency: "",
    visible_smoke: "",
    smoke_spreads: "",
    discomfort: "",
    ventilation: [],
  },
  sources: [],
  indoor_hours: null,
  environment: {
    air_purifier: "",
    kitchen_chimney: "",
    exhaust_fan: "",
    air_conditioning: "",
    air_conditioning_usage: "",
    windows: "",
    ventilation_practice: "",
  },
  other_sources: "",
  other_protection: "",
};

const FUEL_LABELS = Object.fromEntries(HOUSEHOLD_FUEL_OPTIONS);
const SOURCE_LABELS = Object.fromEntries(HOUSEHOLD_SOURCE_OPTIONS);
const DAILY_SOURCE_TYPES = new Set([
  "mosquito_coil",
  "incense",
  "camphor",
  "tobacco_smoke",
  "candles",
]);
const EXPOSURE_SOURCE_TYPES = new Set([
  "dust",
  "mould",
  "pet_dander",
  "construction_dust",
  "cleaning_chemicals",
  "other",
]);
const FREQUENCY_LABELS = {
  multiple_daily: "multiple times daily",
  daily: "daily",
  several_weekly: "several times a week",
  weekly: "weekly",
  rarely: "rarely",
};
const COOKING_FREQUENCY_LABELS = {
  multiple_daily: "multiple times daily",
  once_daily: "once daily",
  several_weekly: "several times weekly",
  weekly: "weekly",
  rarely: "rarely",
};
const ANSWER_LABELS = {
  yes: "Yes",
  sometimes: "Sometimes",
  no: "No",
  not_sure: "Not sure",
  unknown: "Not sure",
};
const WINDOW_LABELS = {
  usually_open: "Usually open",
  usually_closed: "Usually closed",
  varies: "Varies",
  not_sure: "Not sure",
};
const VENTILATION_LABELS = {
  windows: "Windows",
  natural: "Natural ventilation",
  no_proper_ventilation: "No proper kitchen ventilation",
  chimney: "Kitchen chimney",
  exhaust_fan: "Exhaust fan",
};

function isReported(value) {
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "number") return Number.isFinite(value);
  return typeof value === "string" && value.trim().length > 0;
}

function labelValue(value, labels = {}) {
  return labels[value] || value;
}

export function getHouseholdOverviewSections(household, healthProfile) {
  const report = household || EMPTY_HOUSEHOLD_PROFILE;
  const cooking = report.cooking || {};
  const environment = report.environment || {};
  const sources = Array.isArray(report.sources) ? report.sources : [];
  const ventilation = Array.isArray(cooking.ventilation)
    ? cooking.ventilation
    : [];
  const protection = healthProfile?.protection || {};

  const cookingDetails = [
    ...(Array.isArray(cooking.fuels)
      ? cooking.fuels.map((fuel) => FUEL_LABELS[fuel] || fuel)
      : []),
    isReported(cooking.duration_minutes)
      ? `${cooking.duration_minutes} minutes per day`
      : "",
    isReported(cooking.frequency)
      ? `Cooking ${labelValue(cooking.frequency, COOKING_FREQUENCY_LABELS)}`
      : "",
    isReported(cooking.visible_smoke)
      ? `Visible smoke: ${labelValue(cooking.visible_smoke, ANSWER_LABELS)}`
      : "",
    isReported(cooking.smoke_spreads)
      ? `Smoke beyond kitchen: ${labelValue(cooking.smoke_spreads, ANSWER_LABELS)}`
      : "",
    isReported(cooking.discomfort)
      ? `Cooking discomfort: ${labelValue(cooking.discomfort, ANSWER_LABELS)}`
      : "",
  ].filter(Boolean);

  const sourceDetails = sources.map((source) => {
    const type = SOURCE_LABELS[source.type] || source.type || "Other source";
    const frequency = FREQUENCY_LABELS[source.frequency] || source.frequency;
    return frequency ? `${type} · ${frequency}` : type;
  });
  if (isReported(report.other_sources)) {
    sourceDetails.push(report.other_sources.trim());
  }

  const ventilationDetails = [
    isReported(environment.windows)
      ? `Windows ${labelValue(environment.windows, WINDOW_LABELS)}`
      : "",
    isReported(environment.ventilation_practice)
      ? `Ventilation ${labelValue(environment.ventilation_practice, {
          often: "often",
          sometimes: "sometimes",
          rarely: "rarely",
          not_sure: "not sure",
        })}`
      : "",
    ...ventilation
      .filter((item) => item !== "windows" || !isReported(environment.windows))
      .map((item) => VENTILATION_LABELS[item] || item),
    ...["kitchen_chimney", "exhaust_fan"]
      .filter((field) => isReported(environment[field]))
      .map((field) => {
        const label = field === "kitchen_chimney"
          ? "Kitchen chimney"
          : "Exhaust fan";
        return `${label}: ${labelValue(environment[field], ANSWER_LABELS)}`;
      }),
  ].filter(Boolean);

  const equipmentDetails = [
    ["Air purifier", environment.air_purifier || protection.air_purifier],
    ["Kitchen chimney", environment.kitchen_chimney],
    ["Exhaust fan", environment.exhaust_fan || protection.kitchen_exhaust],
    ["Air conditioning", environment.air_conditioning],
    ["N95 mask use", protection.n95_usage],
    ["Other measures", report.other_protection || protection.other_equipment],
  ]
    .filter(([, value]) => isReported(value))
    .map(([label, value]) => {
      const displayed = Array.isArray(value) ? value.join(", ") : value;
      return `${label}: ${labelValue(displayed, ANSWER_LABELS)}`;
    });

  const categories = [
    {
      id: "home",
      title: "Home Environment",
      sectionId: "household-environment",
      completed: isReported(report.indoor_hours),
      summary: isReported(report.indoor_hours)
        ? `${report.indoor_hours} hours indoors per day`
        : "Not reported",
    },
    {
      id: "cooking",
      title: "Cooking and Kitchen Smoke",
      sectionId: "household-cooking",
      completed: cookingDetails.length > 0,
      summary: cookingDetails.length ? cookingDetails.join(" · ") : "Not reported",
    },
    {
      id: "sources",
      title: "Indoor Pollution Sources",
      sectionId: "household-sources",
      completed: sourceDetails.length > 0,
      summary: sourceDetails.length ? sourceDetails.join(" · ") : "Not reported",
    },
    {
      id: "ventilation",
      title: "Ventilation",
      sectionId: "household-ventilation",
      completed: ventilationDetails.length > 0,
      summary: ventilationDetails.length
        ? ventilationDetails.join(" · ")
        : "Not reported",
    },
    {
      id: "protection",
      title: "Protection and Equipment",
      sectionId: "household-protection",
      completed: equipmentDetails.length > 0,
      summary: equipmentDetails.length
        ? equipmentDetails.join(" · ")
        : "Not reported",
    },
  ];

  return {
    categories,
    completedCount: categories.filter((category) => category.completed).length,
  };
}

export function calculateHouseholdAssessment(household) {
  if (!household || typeof household !== "object") return null;

  const cooking = household.cooking || {};
  const fuels = cooking.fuels || [];
  const sources = household.sources || [];
  const ventilation = cooking.ventilation || [];
  const environment = household.environment || {};
  const reported =
    fuels.length > 0 ||
    sources.length > 0 ||
    ["yes", "sometimes"].includes(cooking.visible_smoke) ||
    ["yes", "sometimes"].includes(cooking.smoke_spreads) ||
    ventilation.includes("no_proper_ventilation");
  if (!reported) return null;

  let concern = 0;
  const factors = [];
  const recommendations = [];
  const solidFuel = fuels.some((fuel) =>
    ["firewood", "coal", "charcoal", "kerosene"].includes(fuel)
  );
  const gasFuel = fuels.some((fuel) => ["lpg", "png"].includes(fuel));

  if (solidFuel) {
    concern += 3;
    factors.push(
      `Reported cooking fuel: ${fuels.filter((fuel) =>
        ["firewood", "coal", "charcoal", "kerosene"].includes(fuel)
      ).map((fuel) => FUEL_LABELS[fuel]).join(", ")}.`
    );
    recommendations.push(
      "If feasible, use a cleaner cooking option instead of firewood, coal, charcoal, or kerosene. Keep the cooking area well ventilated and limit others' time near smoke."
    );
  }
  if (gasFuel) {
    concern += 1;
    factors.push(
      `Reported cooking fuel: ${fuels.filter((fuel) =>
        ["lpg", "png"].includes(fuel)
      ).map((fuel) => FUEL_LABELS[fuel]).join(", ")}.`
    );
    recommendations.push(
      "LPG and natural gas cooking can still add combustion pollutants indoors. Use a functioning extractor or suitable ventilation while cooking."
    );
  }
  if (fuels.includes("electricity")) {
    factors.push("Electric or induction cooking is reported; it does not produce combustion smoke at the cooktop.");
  }
  if (
    fuels.length > 0 &&
    ["multiple_daily", "once_daily"].includes(cooking.frequency)
  ) {
    concern += 1;
    factors.push(
      `Cooking is reported ${cooking.frequency === "multiple_daily" ? "multiple times" : "once"} each day.`
    );
  }

  const cookingMinutes = Number(cooking.duration_minutes);
  if (Number.isFinite(cookingMinutes) && cookingMinutes > 120) {
    concern += 2;
    factors.push("Cooking is reported for more than two hours a day.");
  } else if (Number.isFinite(cookingMinutes) && cookingMinutes > 60) {
    concern += 1;
    factors.push("Cooking is reported for more than one hour a day.");
  }
  if (cooking.visible_smoke === "yes") {
    concern += 2;
    factors.push("Visible cooking smoke is reported.");
  } else if (cooking.visible_smoke === "sometimes") {
    concern += 1;
    factors.push("Visible cooking smoke is reported sometimes.");
  }
  if (cooking.smoke_spreads === "yes") {
    concern += 2;
    factors.push("Cooking smoke is reported to spread beyond the kitchen.");
  } else if (cooking.smoke_spreads === "sometimes") {
    concern += 1;
    factors.push("Cooking smoke sometimes spreads beyond the kitchen.");
  }
  if (
    cooking.smoke_spreads === "yes" ||
    cooking.smoke_spreads === "sometimes" ||
    cooking.visible_smoke === "yes" ||
    cooking.visible_smoke === "sometimes"
  ) {
    recommendations.push(
      "Use an exhaust that vents outdoors where available, and keep cooking smoke from drifting into other rooms. When possible, ventilate when outdoor air is cleaner rather than drawing in traffic or construction pollution."
    );
  }

  const hasMechanicalVentilation =
    ventilation.includes("chimney") ||
    ventilation.includes("exhaust_fan") ||
    environment.kitchen_chimney === "yes" ||
    environment.exhaust_fan === "yes";
  const hasNaturalVentilation =
    ventilation.includes("windows") ||
    ventilation.includes("natural") ||
    environment.windows === "usually_open";
  if (ventilation.includes("no_proper_ventilation")) {
    concern += 2;
    factors.push("No proper kitchen ventilation is reported.");
    recommendations.push(
      "Consider a suitable exhaust fan or range hood that vents outdoors, if installation is feasible; ventilation can reduce accumulation but does not remove every pollutant."
    );
  } else if (fuels.length > 0 && !hasMechanicalVentilation && !hasNaturalVentilation) {
    concern += 1;
    factors.push("No kitchen exhaust or natural ventilation is reported.");
    recommendations.push(
      "If feasible, improve kitchen exhaust or ventilation. Open windows only when outdoor air is cleaner than the air you are trying to clear."
    );
  }
  if (cooking.discomfort === "yes" || cooking.discomfort === "sometimes") {
    concern += 1;
    factors.push("Cooking-related discomfort is reported by someone in the household.");
    recommendations.push(
      "Have anyone who feels unwell move away from the cooking area while smoke or strong fumes are present. This guidance does not identify the cause of symptoms."
    );
  }

  const reportedSources = [];
  for (const source of sources) {
    const frequency = source.frequency;
    const label = SOURCE_LABELS[source.type] || source.type;
    reportedSources.push(`${label} (${FREQUENCY_LABELS[frequency] || frequency})`);
    const frequent = ["multiple_daily", "daily"].includes(frequency);
    const recurring = ["several_weekly", "weekly"].includes(frequency);
    if (DAILY_SOURCE_TYPES.has(source.type) && frequent) {
      concern += 2;
    } else if (DAILY_SOURCE_TYPES.has(source.type) && recurring) {
      concern += 1;
    } else if (EXPOSURE_SOURCE_TYPES.has(source.type) && frequent) {
      concern += 1;
    } else if (EXPOSURE_SOURCE_TYPES.has(source.type) && recurring) {
      concern += 1;
    }
    if (Number(source.duration_minutes) >= 120 && frequent) concern += 1;
  }
  if (reportedSources.length > 0) {
    factors.push(`Other reported household sources: ${reportedSources.join(", ")}.`);
  }

  const burningSources = sources.filter((source) =>
    DAILY_SOURCE_TYPES.has(source.type) &&
    ["multiple_daily", "daily", "several_weekly"].includes(source.frequency)
  );
  if (burningSources.some((source) => source.type === "tobacco_smoke")) {
    recommendations.push(
      "Keep tobacco smoke out of indoor spaces; smoke can linger after visible smoke clears."
    );
  }
  if (burningSources.some((source) =>
    ["mosquito_coil", "incense", "camphor", "candles"].includes(source.type)
  )) {
    recommendations.push(
      "Reduce how often mosquito coils, incense, camphor, or candles are burned indoors; consider non-burning alternatives where practical and ventilate safely."
    );
  }
  if (sources.some((source) => source.type === "cleaning_chemicals")) {
    recommendations.push(
      "Use cleaning products as labelled, avoid spraying more than needed, and do not mix products. Ventilate the area when outdoor air conditions allow."
    );
  }
  if (sources.some((source) =>
    ["dust", "construction_dust"].includes(source.type)
  )) {
    recommendations.push(
      "Use damp wiping rather than dry dusting, and reduce dust entry from nearby work where practical. If dust is a reported sensitivity, avoid cleaning during dusty periods."
    );
  }
  if (sources.some((source) => source.type === "mould")) {
    recommendations.push(
      "Look for and address the moisture source, such as a leak or persistent dampness. Avoid disturbing extensive mould; consider qualified help."
    );
  }
  if (sources.some((source) => source.type === "pet_dander")) {
    recommendations.push(
      "If pet dander is a concern, keep sleeping areas clean and consider keeping pets out of the bedroom; follow any advice from your healthcare professional."
    );
  }

  const indoorHours = Number(household.indoor_hours);
  if (Number.isFinite(indoorHours) && indoorHours >= 12 && concern > 0) {
    concern += 1;
    factors.push(`${indoorHours} hours indoors per day is reported, increasing time near household sources.`);
  }

  const level = concern >= 5 ? "higher" : concern >= 2 ? "moderate" : "lower";
  if (recommendations.length === 0) {
    recommendations.push(
      "Keep observing household conditions and update these details if cooking, ventilation, or indoor sources change."
    );
  }
  return {
    level,
    factors,
    recommendations: [...new Set(recommendations)],
    sources: reportedSources,
    mainSources: [
      ...fuels.map((fuel) => FUEL_LABELS[fuel] || fuel),
      ...reportedSources,
    ],
  };
}
