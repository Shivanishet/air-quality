import { Link, useLocation } from "react-router-dom";
import {
  ChevronRight,
  Menu,
  Moon,
  Sun,
  UserRound,
  X,
  Bell,
} from "lucide-react";
import { PAGE_META } from "../navigation";
import AirQualityLocationPicker from "./AirQualityLocationPicker";
import { useUserPreferences } from "../contexts/user-preferences-context";

function Navbar({
  onMenuClick,
  onToggleTheme,
  theme,
  user,
  mobileOpen,
}) {
  const location = useLocation();
  const { unreadNotificationCount } = useUserPreferences();
  const meta = PAGE_META[location.pathname] || {
    title: "AIGuard AI",
    crumbs: [],
  };

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="icon-button mobile-menu-button"
          onClick={onMenuClick}
          aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={mobileOpen}
          aria-controls="main-navigation"
          id="mobile-menu-button"
        >
          {mobileOpen ? (
            <X size={18} aria-hidden="true" />
          ) : (
            <Menu size={18} aria-hidden="true" />
          )}
        </button>

        <nav className="breadcrumb" aria-label="Breadcrumb">
          <Link to="/dashboard">AIGuard AI</Link>
          {meta.crumbs.map((crumb, index) => (
            <span key={crumb} className="breadcrumb-current">
              <ChevronRight size={14} aria-hidden="true" />
              <strong
                aria-current={
                  index === meta.crumbs.length - 1 ? "page" : undefined
                }
              >
                {crumb}
              </strong>
            </span>
          ))}
        </nav>
      </div>

      <div className="topbar-right">
        <AirQualityLocationPicker />

        <button
          type="button"
          className="icon-button theme-toggle"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
          title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
        >
          {theme === "dark" ? (
            <Sun size={17} aria-hidden="true" />
          ) : (
            <Moon size={17} aria-hidden="true" />
          )}
        </button>

        <Link
          to="/alerts"
          className="icon-button notification-button"
          aria-label={
            unreadNotificationCount > 0
              ? `Pollution alerts, ${unreadNotificationCount} unread`
              : "Pollution alerts"
          }
          title="Pollution Alerts"
        >
          <Bell size={16} aria-hidden="true" />
          {unreadNotificationCount > 0 && (
            <span className="notification-bell-count" aria-hidden="true">
              {unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}
            </span>
          )}
        </Link>

        <Link
          to="/profile"
          className="profile-link"
          aria-label="Open Profile & Settings"
        >
          <UserRound size={16} aria-hidden="true" />
          Profile &amp; Settings
        </Link>
        <span className="topbar-user-name">{user?.name}</span>
      </div>
    </header>
  );
}

export default Navbar;
