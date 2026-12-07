import { useRef, useState } from "react";
import { useAuth } from "../contexts/useAuth";
import { resendVerificationEmail } from "../services/api";
import { shouldShowEmailVerificationReminder } from "../utils/emailVerification";

function EmailVerificationReminder() {
  const { user, refreshSession } = useAuth();
  const sendingRef = useRef(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  if (!shouldShowEmailVerificationReminder(user)) return null;

  const handleResend = async () => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setMessage("");
    setError("");
    try {
      const response = await resendVerificationEmail();
      setMessage(response.data.message || "Verification email sent.");
      if (response.data.email_verified) await refreshSession();
    } catch (requestError) {
      setError(
        requestError.response?.data?.error ||
          "Could not resend the verification email. Please try again."
      );
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  return (
    <section
      className="email-verification-reminder"
      aria-labelledby="email-verification-title"
    >
      <div className="email-verification-copy">
        <div className="email-verification-heading">
          <h2 id="email-verification-title">Verify Your Email</h2>
          <p>Verify your email to enable email notifications.</p>
        </div>
        {user.email && (
          <span className="email-verification-address">
            Registered email: {user.email}
          </span>
        )}
        {message && <p className="email-verification-message" role="status">{message}</p>}
        {error && <p className="email-verification-error" role="alert">{error}</p>}
      </div>
      <button
        className="btn-secondary email-verification-resend"
        type="button"
        onClick={handleResend}
        disabled={sending}
      >
        {sending ? "Sending..." : "Resend Verification Email"}
      </button>
    </section>
  );
}

export default EmailVerificationReminder;
