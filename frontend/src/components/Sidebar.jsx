import { NavLink, useLocation } from "react-router-dom";
import {
  Bell,
  Bot,
  ChartNoAxesCombined,
  CalendarDays,
  CloudSun,
  HeartPulse,
  House,
  Map,
  PanelLeftClose,
  PanelLeftOpen,
  SlidersHorizontal,
  User,
  Leaf,
  Wind,
} from "lucide-react";
import { MOBILE_NAV_ITEMS, NAV_GROUPS } from "../navigation";

const ICONS = {
  Bell,
  Bot,
  CalendarDays,
  ChartNoAxesCombined,
  CloudSun,
  HeartPulse,
  House,
  Map,
  SlidersHorizontal,
  User,
  Wind,
};

function Sidebar({ collapsed, onToggle, mobileOpen, onNavigate }) {
  const { pathname } = useLocation();

  const isSectionActive = (item) =>
    item.activePaths.some(
      (path) => pathname === path || pathname.startsWith(`${path}/`)
    );

  const navigationLink = (item, className = "sidebar-link") => {
    const Icon = ICONS[item.icon];
    const active = isSectionActive(item);

    return (
      <NavLink
        key={item.key}
        to={item.to}
        className={`${className} ${active ? "active" : ""}`}
        title={item.label}
        aria-label={item.label}
        aria-current={active ? "page" : undefined}
        onClick={onNavigate}
      >
        {Icon && <Icon size={18} aria-hidden="true" />}
        <span className="nav-label">{item.label}</span>
      </NavLink>
    );
  };

  return (
    <>
      <aside
        id="main-navigation"
        className={`sidebar ${collapsed ? "collapsed" : ""} ${
          mobileOpen ? "mobile-open" : ""
        }`}
        aria-label="AIGuard AI navigation"
      >
        <NavLink
          to="/dashboard"
          className="sidebar-brand"
          onClick={onNavigate}
          aria-label="AIGuard AI dashboard"
        >
          <div className="sidebar-brand-mark" aria-hidden="true">
            <Leaf size={20} />
          </div>
          <div>
            <strong className="sidebar-brand-title">AIGuard AI</strong>
            <p>Your air, understood.</p>
          </div>
        </NavLink>

        <nav className="sidebar-nav" aria-label="Primary navigation">
          {NAV_GROUPS.map((group) => (
            <section className="sidebar-nav-group" key={group.key}>
              <h2 className="sidebar-section-label">{group.label}</h2>
              {group.items.map((item) => navigationLink(item))}
            </section>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-toggle"
            onClick={onToggle}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
          >
            {collapsed ? (
              <PanelLeftOpen size={18} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={18} aria-hidden="true" />
            )}
            <span className="nav-label">{collapsed ? "Expand" : "Collapse"}</span>
          </button>
        </div>
      </aside>
      <nav className="mobile-bottom-nav" aria-label="Primary navigation">
        {MOBILE_NAV_ITEMS.map((item) =>
          navigationLink(item, "mobile-bottom-nav-link")
        )}
      </nav>
    </>
  );
}

export default Sidebar;
