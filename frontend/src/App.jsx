import { Navigate, Route, Routes } from "react-router-dom";
import AppLayout from "./layouts/AppLayout";
import Dashboard from "./pages/Dashboard";
import AirQuality from "./pages/AirQuality";
import Forecast from "./pages/Forecast";
import HistoricalData from "./pages/HistoricalData";
import PollutionTrendsPage from "./pages/PollutionTrendsPage";
import RecommendationsPage from "./pages/RecommendationsPage";
import ActivityPlanner from "./pages/ActivityPlanner";
import ExposureAssessmentPage from "./pages/ExposureAssessmentPage";
import PollutionSimulatorPage from "./pages/PollutionSimulatorPage";
import Hotspots from "./pages/Hotspots";
import Alerts from "./pages/Alerts";
import Assistant from "./pages/Assistant";
import Profile from "./pages/Profile";

function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/air-quality" element={<AirQuality />} />
        <Route path="/forecast" element={<Forecast />} />
        <Route path="/historical-data" element={<HistoricalData />} />
        <Route path="/pollution-trends" element={<PollutionTrendsPage />} />
        <Route path="/recommendations" element={<RecommendationsPage />} />
        <Route path="/activity-planner" element={<ActivityPlanner />} />
        <Route path="/exposure-assessment" element={<ExposureAssessmentPage />} />
        <Route path="/pollution-simulator" element={<PollutionSimulatorPage />} />
        <Route path="/hotspots" element={<Hotspots />} />
        <Route path="/alerts" element={<Alerts />} />
        <Route path="/assistant" element={<Assistant />} />
        <Route path="/profile" element={<Profile />} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

export default App;
