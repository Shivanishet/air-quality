import { NavLink } from "react-router-dom";
import {
  LayoutDashboard,
  Wind,
  CloudSun,
  History,
  TrendingUp,
  HeartPulse,
  CalendarClock,
  Shield,
  SlidersHorizontal,
  MapPin,
  Bell,
  Bot,
  User,
  Leaf,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { NAV_ITEMS } from "../navigation";

const ICONS = {
  LayoutDashboard,
  Wind,
  CloudSun,
  History,
  TrendingUp,
  HeartPulse,
  CalendarClock,
  Shield,
  SlidersHorizontal,
  MapPin,
  Bell,
  Bot,
};

function Sidebar({ collapsed, onToggle, mobileOpen, onNavigate }) {
  return (
    <aside
      className={`sidebar ${collapsed ? "collapsed" : ""} ${
        mobileOpen ? "mobile-open" : ""
      }`}
    >
      <NavLink to="/dashboard" className="sidebar-brand" onClick={onNavigate}>
        <div className="sidebar-brand-mark">
          <Leaf size={20} />
        </div>
        <div>
          <h1>AIGuard AI</h1>
          <p>Air intelligence</p>
        </div>
      </NavLink>

      <nav className="sidebar-nav">
        <div className="sidebar-section-label">Platform</div>
        {NAV_ITEMS.map((item) => {
          const Icon = ICONS[item.icon];

          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `sidebar-link ${isActive ? "active" : ""}`
              }
              title={item.label}
              onClick={onNavigate}
            >
              <Icon size={18} />
              <span className="nav-label">{item.label}</span>
            </NavLink>
          );
        })}

        <div className="sidebar-section-label">Account</div>
        <NavLink
          to="/profile"
          className={({ isActive }) =>
            `sidebar-link ${isActive ? "active" : ""}`
          }
          title="Profile & Settings"
          onClick={onNavigate}
        >
          <User size={18} />
          <span className="nav-label">Profile & Settings</span>
        </NavLink>
      </nav>

      <div className="sidebar-footer">
        <button
          type="button"
          className="sidebar-toggle"
          onClick={onToggle}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          <span className="nav-label">{collapsed ? "Expand" : "Collapse"}</span>
        </button>
      </div>
    </aside>
  );
}

export default Sidebar;
