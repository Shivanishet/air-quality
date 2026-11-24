import { useState } from "react";
import { Bell } from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import HealthProfile from "../components/HealthProfile";

function Profile() {
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    typeof window !== "undefined" &&
      "Notification" in window &&
      Notification.permission === "granted"
  );

  const requestNotificationPermission = async () => {
    if (!("Notification" in window)) {
      window.alert("Your browser does not support notifications.");
      return;
    }

    try {
      const permission = await Notification.requestPermission();
      setNotificationsEnabled(permission === "granted");
    } catch (error) {
      console.error("Notification permission error:", error);
    }
  };

  return (
    <div>
      <PageHeader
        title="Profile and settings"
        description="Your health profile is stored in this browser and used by recommendations, the activity planner, and pollution alerts."
      />

      <HealthProfile />

      <section className="surface-card" style={{ marginTop: 18 }}>
        <h3 style={{ marginTop: 0 }}>Notification preferences</h3>
        <p>
          Browser notifications are requested by the alerts system. You can
          enable them here as well.
        </p>
        <button
          type="button"
          className="refresh-button"
          onClick={requestNotificationPermission}
          disabled={notificationsEnabled}
        >
          <Bell size={16} />
          {notificationsEnabled
            ? "Notifications enabled"
            : "Enable browser notifications"}
        </button>
      </section>
    </div>
  );
}

export default Profile;
