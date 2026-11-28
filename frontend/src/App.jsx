import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import AppLayout from "./layouts/AppLayout";
import { AuthProvider } from "./contexts/AuthProvider";
import { useAuth } from "./contexts/useAuth";
import { ThemeProvider } from "./contexts/ThemeProvider";
import LoadingState from "./components/ui/LoadingState";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import Dashboard from "./pages/Dashboard";
import AirQuality from "./pages/AirQuality";
import Forecast from "./pages/Forecast";
import PollutionTrendsPage from "./pages/PollutionTrendsPage";
import RecommendationsPage from "./pages/RecommendationsPage";
import ActivityPlanner from "./pages/ActivityPlanner";
import PollutionSimulatorPage from "./pages/PollutionSimulatorPage";
import Hotspots from "./pages/Hotspots";
import Alerts from "./pages/Alerts";
import Assistant from "./pages/Assistant";
import Profile from "./pages/Profile";

function RequireAuth() {
  const { loading, user } = useAuth();
  const location = useLocation();

  if (loading) return <LoadingState message="Checking your sign-in..." />;
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  return <Outlet />;
}

function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route element={<RequireAuth />}>
            <Route element={<AppLayout />}>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/air-quality" element={<AirQuality />} />
              <Route path="/forecast" element={<Forecast />} />
              <Route
                path="/historical-data"
                element={<Navigate to="/pollution-trends" replace />}
              />
              <Route path="/pollution-trends" element={<PollutionTrendsPage />} />
              <Route path="/recommendations" element={<RecommendationsPage />} />
              <Route path="/activity-planner" element={<ActivityPlanner />} />
              <Route
                path="/exposure-assessment"
                element={<Navigate to="/pollution-simulator" replace />}
              />
              <Route path="/pollution-simulator" element={<PollutionSimulatorPage />} />
              <Route path="/hotspots" element={<Hotspots />} />
              <Route path="/alerts" element={<Alerts />} />
              <Route path="/assistant" element={<Assistant />} />
              <Route path="/profile" element={<Profile />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </ThemeProvider>
    </AuthProvider>
  );
}

export default App;
