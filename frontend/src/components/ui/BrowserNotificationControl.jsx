import { useEffect, useState } from "react";
import { Bell, CircleCheck } from "lucide-react";

function getPermission() {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return Notification.permission;
}

function BrowserNotificationControl({ className }) {
  const [permission, setPermission] = useState(getPermission);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const syncPermission = () => setPermission(getPermission());
    window.addEventListener("focus", syncPermission);
    return () => window.removeEventListener("focus", syncPermission);
  }, []);

  const handleClick = async () => {
    if (permission === "unsupported") {
      setMessage("This browser does not support desktop notifications.");
      return;
    }

    try {
      const currentPermission =
        Notification.permission === "default"
          ? await Notification.requestPermission()
          : Notification.permission;
      setPermission(currentPermission);

      if (currentPermission === "granted") {
        const notification = new Notification("AIGuard test notification", {
          body: "Browser notifications are working.",
          tag: "aiguard-notification-test",
        });
        notification.onclick = () => window.focus();
        setMessage("Test notification sent.");
      } else if (currentPermission === "denied") {
        setMessage(
          "Notifications are blocked. Allow them in this site's browser settings."
        );
      } else {
        setMessage("Notification permission was not granted.");
      }
    } catch (error) {
      console.error("Browser notification error:", error);
      setMessage("Could not send a notification. Check your browser settings.");
    }
  };

  const buttonLabel =
    permission === "granted"
      ? "Send test notification"
      : permission === "denied"
        ? "Notifications blocked"
        : permission === "unsupported"
          ? "Check notification support"
          : "Enable browser notifications";

  const statusMessage =
    permission === "granted"
      ? "Notifications are enabled in this browser."
      : permission === "denied"
        ? "Allow notifications in your browser's site settings to turn them on."
        : permission === "unsupported"
          ? "This browser does not support desktop notifications."
          : "Turn on browser alerts to receive pollution updates.";

  return (
    <div className="browser-notification-control">
      <div className="browser-notification-actions">
        {permission === "granted" && (
          <span className="notification-enabled-status">
            <CircleCheck size={16} />
            Notifications enabled
          </span>
        )}
        <button
          type="button"
          className={className}
          onClick={handleClick}
          aria-label={buttonLabel}
        >
          <Bell size={16} />
          {buttonLabel}
        </button>
      </div>
      {(message || permission !== "granted") && (
        <p
          className="browser-notification-status"
          role="status"
          aria-live="polite"
        >
          {message || statusMessage}
        </p>
      )}
    </div>
  );
}

export default BrowserNotificationControl;
