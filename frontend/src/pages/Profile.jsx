
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { LogOut, ShieldCheck } from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import HealthProfile from "../components/HealthProfile";
import LoadingState from "../components/ui/LoadingState";
import NotificationPreferencesControl from "../components/ui/NotificationPreferencesControl";
import { useAuth } from "../contexts/useAuth";
import { useUserPreferences } from "../contexts/user-preferences-context";

function Profile() {
  const { healthProfileLoading, profileCompletionError } =
    useUserPreferences();

  const { logout } = useAuth();
  const navigate = useNavigate();

  const [logoutError, setLogoutError] = useState("");
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);

  const logoutInFlight = useRef(false);

  const handleLogout = async () => {
    if (logoutInFlight.current) return;

    logoutInFlight.current = true;
    setLogoutLoading(true);
    setLogoutError("");

    try {
      await logout();
      setLogoutDialogOpen(false);
      navigate("/login", { replace: true });
    } catch (error) {
      console.error("Could not sign out:", error);
      setLogoutError("Could not sign out. Please try again.");
    } finally {
      logoutInFlight.current = false;
      setLogoutLoading(false);
    }
  };

  if (healthProfileLoading) {
    return (
      <LoadingState message="Loading your saved health profile..." />
    );
  }

  return (
    <div>
      <PageHeader
        title="Profile & Settings"
        description="Manage your health profile and account settings."
      />

      {profileCompletionError && (
        <p className="health-error" role="alert">
          {profileCompletionError}
        </p>
      )}

      <HealthProfile />

      <section className="surface-card profile-notification-settings">
        <div>
          <h2>Notifications</h2>
          <p>
            Use the switches to enable or disable each alert channel.
          </p>
        </div>

        <NotificationPreferencesControl />
      </section>

      <section className="surface-card profile-account-settings">
        <div className="profile-account-copy">
          <span className="profile-account-icon">
            <ShieldCheck size={20} aria-hidden="true" />
          </span>

          <div>
            <h2>Account & Security</h2>
            <p>
              Securely end your current AIGuard AI session on this device.
            </p>
          </div>
        </div>

        <button
          className="profile-signout-button"
          type="button"
          onClick={() => {
            setLogoutError("");
            setLogoutDialogOpen(true);
          }}
        >
          <LogOut size={16} aria-hidden="true" />
          Sign Out
        </button>

        {logoutDialogOpen && (
          <div
            className="profile-confirm-backdrop"
            role="presentation"
            onMouseDown={(event) => {
              if (
                event.target === event.currentTarget &&
                !logoutLoading
              ) {
                setLogoutDialogOpen(false);
                setLogoutError("");
              }
            }}
          >
            <div
              className="profile-confirm-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="signout-title"
            >
              <h3 id="signout-title">
                Sign out of AIGuard AI?
              </h3>

              <p>
                Your saved profile and notification preferences remain
                available after you sign back in.
              </p>

              {logoutError && (
                <p className="auth-inline-error" role="alert">
                  {logoutError}
                </p>
              )}

              <div className="profile-confirm-actions">
                <button
                  type="button"
                  className="button-quiet"
                  onClick={() => {
                    setLogoutDialogOpen(false);
                    setLogoutError("");
                  }}
                  disabled={logoutLoading}
                >
                  Cancel
                </button>

                <button
                  type="button"
                  className="profile-signout-confirm"
                  onClick={handleLogout}
                  disabled={logoutLoading}
                >
                  <LogOut size={16} aria-hidden="true" />
                  {logoutLoading ? "Signing out..." : "Sign Out"}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export default Profile;
