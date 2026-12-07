import { useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Link } from "react-router-dom";
import AuthShell from "../components/AuthShell";
import {
  confirmPasswordReset,
  validatePasswordReset,
} from "../services/api";

function readResetToken() {
  return new URLSearchParams(window.location.hash.slice(1)).get("token") || "";
}

function ResetPassword() {
  const [token] = useState(readResetToken);
  const [status, setStatus] = useState(() => token ? "checking" : "invalid");
  const [validationError, setValidationError] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) return undefined;

    let active = true;
    validatePasswordReset(token)
      .then((response) => {
        if (!active) return;
        if (response.data.valid) {
          setStatus("valid");
        } else {
          setStatus("invalid");
        }
      })
      .catch((requestError) => {
        if (!active) return;
        setValidationError(
          requestError.response?.data?.error ||
            "Could not validate this reset link. Check your connection and try again."
        );
        setStatus("error");
      });

    return () => {
      active = false;
    };
  }, [token]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    if (password.length < 8 || password.length > 128) {
      setError("Password must be between 8 and 128 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      await confirmPasswordReset(token, password);
      setStatus("success");
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}`
      );
    } catch (requestError) {
      setError(
        requestError.response?.data?.error ||
          "Could not reset your password. Request a new reset link and try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  let content;
  if (status === "checking") {
    content = <p className="auth-form-intro" role="status">Checking your reset link…</p>;
  } else if (status === "success") {
    content = (
      <div className="auth-success" role="status">
        <p>Your password has been changed. You can now sign in.</p>
        <Link className="auth-action-link" to="/login">Return to Login</Link>
      </div>
    );
  } else if (status === "invalid") {
    content = (
      <div className="auth-error" role="alert">
        This reset link is invalid, expired, or already used.
        <p><Link to="/forgot-password">Request another reset link</Link></p>
      </div>
    );
  } else if (status === "error") {
    content = (
      <div className="auth-error" role="alert">
        {validationError}
        <p><Link to="/forgot-password">Request another reset link</Link></p>
      </div>
    );
  } else {
    content = (
      <>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <form className="auth-form" onSubmit={handleSubmit}>
          <label>
            New password
            <span className="auth-password-field">
              <input
                type={showPassword ? "text" : "password"}
                name="new-password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
              <button
                type="button"
                className="auth-password-toggle"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? "Hide new password" : "Show new password"}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </span>
          </label>
          <label>
            Confirm new password
            <span className="auth-password-field">
              <input
                type={showConfirmPassword ? "text" : "password"}
                name="confirm-new-password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
              />
              <button
                type="button"
                className="auth-password-toggle"
                onClick={() => setShowConfirmPassword((value) => !value)}
                aria-label={showConfirmPassword
                  ? "Hide confirmation password"
                  : "Show confirmation password"}
              >
                {showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </span>
          </label>
          <button type="submit" className="auth-submit" disabled={submitting}>
            {submitting ? "Updating..." : "Reset Password"}
          </button>
        </form>
      </>
    );
  }

  return (
    <AuthShell
      heading="Reset Password"
      intro="Choose a new password for your AIGuard account."
      footer={<Link to="/login">Back to sign in</Link>}
    >
      {content}
    </AuthShell>
  );
}

export default ResetPassword;
