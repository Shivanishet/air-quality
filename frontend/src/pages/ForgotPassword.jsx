import { useState } from "react";
import { Link } from "react-router-dom";
import AuthShell from "../components/AuthShell";
import { requestPasswordReset } from "../services/api";

function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      await requestPasswordReset(email);
      setSent(true);
    } catch (requestError) {
      setError(
        requestError.response?.data?.error ||
          "Could not submit the request. Please try again shortly."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      heading="Forgot Password?"
      intro="Enter the email address associated with your account."
      footer={<Link to="/login">Back to sign in</Link>}
    >
      {sent ? (
        <div className="auth-success" role="status">
          <p>
            If an account exists for that email, password reset instructions
            will be sent shortly. Check your inbox and spam folder.
          </p>
        </div>
      ) : (
        <>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <form className="auth-form" onSubmit={handleSubmit}>
            <label>
              Email address
              <input
                type="email"
                name="email"
                autoComplete="email"
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                required
              />
            </label>
            <button type="submit" className="auth-submit" disabled={submitting}>
              {submitting ? "Sending..." : "Send Reset Link"}
            </button>
          </form>
        </>
      )}
    </AuthShell>
  );
}

export default ForgotPassword;
