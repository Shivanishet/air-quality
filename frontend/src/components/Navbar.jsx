import { Link, useLocation } from "react-router-dom";
import { ChevronRight, LogOut, MapPin, Menu, Moon, Sun, UserRound } from "lucide-react";
import { PAGE_META } from "../navigation";

function Navbar({ onMenuClick, onToggleTheme, onLogout, theme, user }) {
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
          aria-label="Open navigation"
        >
          <Menu size={18} />
        </button>

        <nav className="breadcrumb" aria-label="Breadcrumb">
          <Link to="/dashboard">AIGuard AI</Link>
          {meta.crumbs.map((crumb) => (
            <span key={crumb} style={{ display: "inline-flex", gap: 8 }}>
              <ChevronRight size={14} />
              <strong>{crumb}</strong>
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
          {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
        </button>
      </div>

      <div className="topbar-right">
        <div className="location-chip">
          <span className="status-dot" />
          <MapPin size={14} />
          Bengaluru, India
        </div>

        <Link to="/profile" className="profile-link">
          <UserRound size={16} />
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
          <LogOut size={16} />
        </button>
      </div>
    </header>
  );
}

export default Navbar;
