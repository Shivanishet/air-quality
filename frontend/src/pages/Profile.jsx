import PageHeader from "../components/ui/PageHeader";
import HealthProfile from "../components/HealthProfile";
import BrowserNotificationControl from "../components/ui/BrowserNotificationControl";

function Profile() {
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
          Automatic alerts are checked when you sign in, every 15 minutes, and
          when you return to the tab. You’ll get an alert at the first check if
          AQI is above 100 or a tracked pollutant exceeds its limit. The same
          alert is not repeated on every check; a changed condition may trigger
          another. Keep AIGuard open and allow browser notifications; checks
          stop when the browser is closed. The test button sends a sample only.
        </p>
        <BrowserNotificationControl className="refresh-button" />
      </section>
    </div>
  );
}

export default Profile;
