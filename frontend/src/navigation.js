export const NAV_ITEMS = [
  {
    to: "/dashboard",
    label: "Overview",
    description: "Live AQI snapshot and shortcuts to every tool.",
    icon: "LayoutDashboard",
  },
  {
    to: "/air-quality",
    label: "Live Air Quality",
    description: "Current AQI, pollutants, and health guidance.",
    icon: "Wind",
  },
  {
    to: "/forecast",
    label: "AQI Forecast",
    description: "24-hour machine learning AQI predictions.",
    icon: "CloudSun",
  },
  {
    to: "/historical-data",
    label: "Historical Data",
    description: "Filter and chart past Bengaluru AQI readings.",
    icon: "History",
  },
  {
    to: "/pollution-trends",
    label: "Pollution Trends",
    description: "Averages, peaks, and pollutant patterns over time.",
    icon: "TrendingUp",
  },
  {
    to: "/recommendations",
    label: "Recommendations",
    description: "Health-aware activity suggestions from live AQI.",
    icon: "HeartPulse",
  },
  {
    to: "/activity-planner",
    label: "Activity Planner",
    description: "Find lower-AQI time slots for outdoor activity.",
    icon: "CalendarClock",
  },
  {
    to: "/exposure-assessment",
    label: "Exposure Assessment",
    description: "Estimate PM concentration-time for a duration.",
    icon: "Shield",
  },
  {
    to: "/pollution-simulator",
    label: "Pollution Simulator",
    description: "Explore hypothetical PM2.5 and PM10 changes.",
    icon: "SlidersHorizontal",
  },
  {
    to: "/hotspots",
    label: "Pollution Hotspots",
    description: "Check an area on the map, compare cities, and ask the AI guide.",
    icon: "MapPin",
  },
  {
    to: "/alerts",
    label: "Pollution Alerts",
    description: "Active alerts, history, and notification settings.",
    icon: "Bell",
  },
  {
    to: "/assistant",
    label: "AI Assistant",
    description: "Ask AIGuard about pollution, AQI, and health effects.",
    icon: "Bot",
  },
];

export const PAGE_META = {
  "/dashboard": {
    title: "Overview",
    crumbs: ["Overview"],
  },
  "/air-quality": {
    title: "Live Air Quality",
    crumbs: ["Live Air Quality"],
  },
  "/forecast": {
    title: "AQI Forecast",
    crumbs: ["AQI Forecast"],
  },
  "/historical-data": {
    title: "Historical Air Quality",
    crumbs: ["Historical Data"],
  },
  "/pollution-trends": {
    title: "Pollution Trend Analysis",
    crumbs: ["Pollution Trends"],
  },
  "/recommendations": {
    title: "Health-Aware Recommendations",
    crumbs: ["Recommendations"],
  },
  "/activity-planner": {
    title: "Smart Activity Planner",
    crumbs: ["Activity Planner"],
  },
  "/exposure-assessment": {
    title: "Pollution Exposure Assessment",
    crumbs: ["Exposure Assessment"],
  },
  "/pollution-simulator": {
    title: "What-If Pollution Simulator",
    crumbs: ["Pollution Simulator"],
  },
  "/hotspots": {
    title: "Pollution Hotspots",
    crumbs: ["Pollution Hotspots"],
  },
  "/alerts": {
    title: "Intelligent Pollution Alerts",
    crumbs: ["Pollution Alerts"],
  },
  "/assistant": {
    title: "AI Pollution Assistant",
    crumbs: ["AI Assistant"],
  },
  "/profile": {
    title: "Profile & Settings",
    crumbs: ["Profile"],
  },
};
