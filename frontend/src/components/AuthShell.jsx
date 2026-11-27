import { Link } from "react-router-dom";
import { Moon, ShieldCheck, Sun, Wind } from "lucide-react";
import { useTheme } from "../contexts/useTheme";
import "../styles/auth.css";

function AuthShell({ children, heading, intro, footer }) {
  const { theme, toggleTheme } = useTheme();

  return (
    <main className="auth-page">
      <div className="auth-layout">
        <section className="auth-story">
          <Link className="auth-brand" to="/login">
            <span className="auth-brand-mark"><Wind size={20} /></span>
            <span>AIGuard <small>Air made clearer</small></span>
          </Link>

          <div className="auth-copy">
            <p className="auth-eyebrow">BENGALURU AIR QUALITY</p>
            <h1>Know the air. Make a healthier plan.</h1>
            <p>
              Follow local air quality, see what may change next, and get
              practical guidance in plain language.
            </p>
          </div>

          <div className="auth-visual" aria-hidden="true">
            <div className="auth-orbit auth-orbit-one" />
            <div className="auth-orbit auth-orbit-two" />
            <div className="auth-particle auth-particle-one" />
            <div className="auth-particle auth-particle-two" />
            <div className="auth-air-card">
              <span className="auth-air-icon"><Wind size={19} /></span>
              <span className="auth-air-caption">AIR QUALITY GUIDE</span>
              <strong>Clearer choices</strong>
              <span className="auth-air-caption">Live readings · Local guidance</span>
              <div className="auth-air-bars">
                <i /><i /><i /><i /><i /><i /><i /><i /><i /><i />
              </div>
            </div>
          </div>

          <div className="auth-points">
            <span><ShieldCheck size={16} /> Private sign-in</span>
            <span>Live readings</span>
            <span>Health-friendly tips</span>
          </div>
        </section>

        <section className="auth-panel">
          <button
            type="button"
            className="icon-button auth-theme-toggle"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
          >
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <div className="auth-form-wrap">
            <p className="auth-form-kicker">WELCOME TO AIGUARD</p>
            <h2>{heading}</h2>
            <p className="auth-form-intro">{intro}</p>
            {children}
            <div className="auth-footer">{footer}</div>
            <p className="auth-security-note">
              Your password is protected and never shown in your profile.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}

export default AuthShell;
