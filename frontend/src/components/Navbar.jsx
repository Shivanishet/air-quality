import { Link, useLocation } from "react-router-dom";
import {
  ChevronRight,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Sun,
  UserRound,
  X,
} from "lucide-react";
import { PAGE_META } from "../navigation";

function Navbar({
  onMenuClick,
  onToggleTheme,
  onLogout,
  theme,
  user,
  mobileOpen,
}) {
  const location = useLocation();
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
      </div>

      <div className="topbar-right">
        <div className="location-chip">
          <span className="status-dot" aria-hidden="true" />
          <MapPin size={14} aria-hidden="true" />
          Bengaluru, India
        </div>

        <Link to="/profile" className="profile-link" aria-label="Open health profile">
          <UserRound size={16} aria-hidden="true" />
          Health profile
        </Link>
        <span className="topbar-user-name">{user?.name}</span>
        <button
          type="button"
          className="icon-button logout-button"
          onClick={onLogout}
          aria-label="Sign out"
          title="Sign out"
        >
          <LogOut size={16} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}

export default Navbar;
