export default function NotificationToggle({
  checked,
  onChange,
  label,
  ariaLabel,
  disabled = false,
}) {
  return (
    <div className={`notification-toggle${disabled ? " is-disabled" : ""}`}>
      {label && <span className="notification-toggle-label">{label}</span>}
      <span className="notification-toggle-control">
        <button
          className="notification-toggle-button"
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={ariaLabel || label}
          disabled={disabled}
          onClick={() => onChange(!checked)}
        >
          <span className="notification-toggle-track" aria-hidden="true">
            <span className="notification-toggle-on">ON</span>
            <span className="notification-toggle-off">OFF</span>
            <span className="notification-toggle-thumb" />
          </span>
        </button>
      </span>
    </div>
  );
}
