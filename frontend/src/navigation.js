export const NAV_GROUPS = [
  {
    key: "air-quality",
    label: "Air Quality",
    items: [
      {
        key: "today",
        to: "/dashboard",
        label: "Today",
        icon: "House",
        activePaths: ["/dashboard"],
      },
      {
        key: "map",
        to: "/hotspots",
        label: "Air Quality Map",
        icon: "Map",
        activePaths: ["/hotspots"],
      },
      {
        key: "home-air",
        to: "/household-exposure",
        label: "Home Air Quality",
        icon: "Wind",
        activePaths: ["/household-exposure"],
      },
    ],
  },
  {
    key: "planning",
    label: "Planning",
    items: [
      {
        key: "activity-planner",
        to: "/activity-planner",
        label: "Activity Planner",
        icon: "CalendarDays",
        activePaths: ["/activity-planner"],
      },
      {
        key: "recommendations",
        to: "/recommendations",
        label: "Health Recommendations",
        icon: "HeartPulse",
        activePaths: ["/recommendations"],
      },
    ],
  },
  {
    key: "insights",
    label: "Insights",
    items: [
      {
        key: "forecast",
        to: "/forecast",
        label: "AQI Forecast",
        icon: "CloudSun",
        activePaths: ["/forecast"],
      },
      {
        key: "trends",
        to: "/pollution-trends",
        label: "Pollution Trends",
        icon: "ChartNoAxesCombined",
        activePaths: ["/pollution-trends", "/insights"],
      },
      {
        key: "simulator",
        to: "/pollution-simulator",
        label: "Pollution Simulator",
        icon: "SlidersHorizontal",
        activePaths: ["/pollution-simulator"],
      },
      {
        key: "assistant",
        to: "/assistant",
        label: "AI Assistant",
        icon: "Bot",
        activePaths: ["/assistant"],
      },
    ],
  },
  {
    key: "account",
    label: "Account",
    items: [
      {
        key: "alerts",
        to: "/alerts",
        label: "Pollution Alerts",
        icon: "Bell",
        activePaths: ["/alerts"],
      },
      {
        key: "profile",
        to: "/profile",
        label: "Profile & Settings",
        icon: "User",
        activePaths: ["/profile"],
      },
    ],
  },
];

export const MOBILE_NAV_ITEMS = [
  {
    key: "today",
    to: "/dashboard",
    label: "Today",
    icon: "House",
    activePaths: ["/dashboard"],
  },
  {
    key: "plan",
    to: "/activity-planner",
    label: "Plan",
    icon: "CalendarDays",
    activePaths: ["/activity-planner", "/recommendations"],
  },
  {
    key: "map",
    to: "/hotspots",
    label: "Map",
    icon: "Map",
    activePaths: ["/hotspots"],
  },
  {
    key: "insights",
    to: "/pollution-trends",
    label: "Insights",
    icon: "ChartNoAxesCombined",
    activePaths: [
      "/forecast",
      "/pollution-trends",
      "/pollution-simulator",
      "/assistant",
    ],
  },
];

export const PAGE_META = {
  "/dashboard": {
    title: "Today",
    crumbs: ["Today"],
  },
  "/activity-planner": {
    title: "Activity Planner",
    crumbs: ["Planning", "Activity Planner"],
  },
  "/recommendations": {
    title: "Health Recommendations",
    crumbs: ["Planning", "Health Recommendations"],
  },
  "/hotspots": {
    title: "Air Quality Map",
    crumbs: ["Air Quality", "Map"],
  },
  "/insights": {
    title: "Insights",
    crumbs: ["Insights"],
  },
  "/forecast": {
    title: "AQI Forecast",
    crumbs: ["Insights", "AQI Forecast"],
  },
  "/pollution-trends": {
    title: "Pollution Trends",
    crumbs: ["Insights", "Pollution Trends"],
  },
  "/pollution-simulator": {
    title: "Pollution Simulator",
    crumbs: ["Insights", "Pollution Simulator"],
  },
  "/assistant": {
    title: "AI Assistant",
    crumbs: ["Insights", "AI Assistant"],
  },
  "/alerts": {
    title: "Pollution Alerts",
    crumbs: ["Account", "Pollution Alerts"],
  },
  "/profile": {
    title: "Profile & Settings",
    crumbs: ["Account", "Profile & Settings"],
  },
  "/household-exposure": {
    title: "Home Air Quality",
    crumbs: ["Air Quality", "Home Air Quality"],
  },
};
