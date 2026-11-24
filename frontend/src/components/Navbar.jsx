import { useState } from "react";
import {
  Activity,
  LayoutDashboard,
  Menu,
  X,
} from "lucide-react";

function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);

  const scrollToSection = (id) => {
    document.getElementById(id)?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });

    setMenuOpen(false);
  };

  return (
    <nav className="navbar">
      <div
        className="logo"
        onClick={() => scrollToSection("dashboard-top")}
      >
        <Activity size={28} />
        <h2>AIGuard</h2>
      </div>

      <div className={`nav-links ${menuOpen ? "mobile-open" : ""}`}>
        <button
          className="nav-button active"
          onClick={() => scrollToSection("dashboard-top")}
        >
          <LayoutDashboard size={18} />
          Dashboard
        </button>

        <button
          className="nav-button"
          onClick={() => scrollToSection("air-quality")}
        >
          Air Quality
        </button>

        <button
          className="nav-button"
          onClick={() => scrollToSection("forecast")}
        >
          Forecast
        </button>

        <button
          className="nav-button"
          onClick={() => scrollToSection("history")}
        >
          History
        </button>
      </div>

      <div className="location">
        <span className="status-dot"></span>
        Bengaluru, India
      </div>

      <button
        className="menu-toggle"
        onClick={() => setMenuOpen(!menuOpen)}
        aria-label="Toggle navigation menu"
      >
        {menuOpen ? <X size={25} /> : <Menu size={25} />}
      </button>
    </nav>
  );
}

export default Navbar;