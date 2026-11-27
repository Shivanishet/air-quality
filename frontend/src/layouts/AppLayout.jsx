import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Outlet } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import Navbar from "../components/Navbar";
import { useAuth } from "../contexts/useAuth";
import { useTheme } from "../contexts/useTheme";
import AQINotificationMonitor from "../components/AQINotificationMonitor";

function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const closeMobile = () => setMobileOpen(false);

  const handleLogout = async () => {
    try {
      await logout();
      navigate("/login", { replace: true });
    } catch (error) {
      console.error("Could not sign out:", error);
      setLogoutError("Could not sign out. Please try again.");
    }
  };

  return (
    <div className="app-shell">
      <AQINotificationMonitor />
      <div
        className={`mobile-nav-overlay ${mobileOpen ? "visible" : ""}`}
        onClick={closeMobile}
      />

      <Sidebar
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        onToggle={() => setCollapsed((value) => !value)}
        onNavigate={closeMobile}
      />

      <div className="app-main">
        <Navbar
          theme={theme}
          onToggleTheme={toggleTheme}
          onMenuClick={() => setMobileOpen((value) => !value)}
          onLogout={handleLogout}
          user={user}
        />
        {logoutError && <p className="auth-inline-error">{logoutError}</p>}
        <div className="page-content">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

export default AppLayout;
