import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import AppLayout from "./layouts/AppLayout";
import { AuthProvider } from "./contexts/AuthProvider";
import { useAuth } from "./contexts/useAuth";
import { ThemeProvider } from "./contexts/ThemeProvider";
import LoadingState from "./components/ui/LoadingState";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import Intro from "./pages/Intro";
import Dashboard from "./pages/Dashboard";
import Forecast from "./pages/Forecast";
import PollutionTrendsPage from "./pages/PollutionTrendsPage";
import RecommendationsPage from "./pages/RecommendationsPage";
import ActivityPlanner from "./pages/ActivityPlanner";
import PollutionSimulatorPage from "./pages/PollutionSimulatorPage";
import Hotspots from "./pages/Hotspots";
import Alerts from "./pages/Alerts";
import Assistant from "./pages/Assistant";
import Profile from "./pages/Profile";
import HouseholdExposure from "./pages/HouseholdExposure";
import VerifyEmail from "./pages/VerifyEmail";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import { hasCompletedIntro } from "./utils/intro";

function RequireAuth() {
  const { loading, user } = useAuth();
  const location = useLocation();

  if (loading) return <LoadingState message="Checking your sign-in..." />;
  if (!user) {
    return (
      <Navigate
        to={hasCompletedIntro() ? "/login" : "/intro"}
        replace
        state={{ from: location }}
      />
    );
  }
  return <Outlet />;
}

function RequireIntro({ children }) {
  const { loading, user } = useAuth();
  const location = useLocation();

  if (loading) return <LoadingState message="Checking your sign-in..." />;
  if (user) return <Navigate to="/dashboard" replace />;
  if (!hasCompletedIntro()) {
    return <Navigate to="/intro" replace state={{ from: location }} />;
  }
  return children;
}

function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <Routes>
          <Route path="/intro" element={<Intro />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route
            path="/login"
            element={<RequireIntro><Login /></RequireIntro>}
          />
          <Route
            path="/signup"
            element={<RequireIntro><Signup /></RequireIntro>}
          />
          <Route element={<RequireAuth />}>
            <Route element={<AppLayout />}>
              <Route path="/onboarding" element={<Navigate to="/dashboard" replace />} />
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route
                path="/insights"
                element={<Navigate to="/pollution-trends" replace />}
              />
              <Route
                path="/air-quality"
                element={<Navigate to="/dashboard" replace />}
              />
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
              <Route
                path="/household-exposure"
                element={<HouseholdExposure />}
              />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </ThemeProvider>
    </AuthProvider>
  );
}

export default App;
