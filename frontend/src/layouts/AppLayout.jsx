import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Outlet } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import Navbar from "../components/Navbar";
import { useAuth } from "../contexts/useAuth";
import { useTheme } from "../contexts/useTheme";
import { UserPreferencesProvider } from "../contexts/UserPreferencesProvider";
import AQINotificationMonitor from "../components/AQINotificationMonitor";
import LegacyPreferencesMigration from "../components/LegacyPreferencesMigration";

function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const closeMobile = () => {
    setMobileOpen(false);
    if (window.matchMedia("(max-width: 960px)").matches) {
      window.requestAnimationFrame(() => {
        document.getElementById("main-content")?.focus();
      });
    }
  };

  useEffect(() => {
    if (!mobileOpen) return undefined;

    const handleEscape = (event) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
        window.requestAnimationFrame(() => {
          document.getElementById("mobile-menu-button")?.focus();
        });
      }
    };

    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [mobileOpen]);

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
    <UserPreferencesProvider>
      <div className="app-shell">
        <AQINotificationMonitor />
        <LegacyPreferencesMigration />
        <a className="skip-link" href="#main-content">
          Skip to main content
        </a>
        <button
          type="button"
          className={`mobile-nav-overlay ${mobileOpen ? "visible" : ""}`}
          onClick={closeMobile}
          aria-label="Close navigation"
          aria-hidden={!mobileOpen}
          tabIndex={mobileOpen ? 0 : -1}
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
            mobileOpen={mobileOpen}
          />
          {logoutError && <p className="auth-inline-error">{logoutError}</p>}
          <main className="page-content" id="main-content" tabIndex="-1">
            <Outlet />
          </main>
        </div>
      </div>
    </UserPreferencesProvider>
  );
}

export default AppLayout;
