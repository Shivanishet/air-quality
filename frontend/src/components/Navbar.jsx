import { Link, useLocation } from "react-router-dom";
import { ChevronRight, MapPin, Menu, UserRound } from "lucide-react";
import { PAGE_META } from "../navigation";

function Navbar({ onMenuClick }) {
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
      </div>
    </header>
  );
}

export default Navbar;
