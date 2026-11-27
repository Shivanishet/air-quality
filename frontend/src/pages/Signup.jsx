import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/useAuth";
import AuthShell from "../components/AuthShell";

function Signup() {
  const { loading, sessionError, signup, user } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!loading && user) return <Navigate to="/dashboard" replace />;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    if (password !== confirmPassword) {
      setError("Those passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      await signup(name, email, password);
      navigate("/dashboard", { replace: true });
    } catch (requestError) {
      setError(
        requestError.response?.data?.error ||
          "Could not create your account. Check your connection and try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      heading="Create your account"
      intro="Use your email to save your profile and get a more personal air quality experience."
      footer={<>Already have an account? <Link to="/login">Sign in</Link></>}
    >
      {(error || sessionError) && (
        <p className="auth-error" role="alert">{error || sessionError}</p>
      )}
      <form className="auth-form" onSubmit={handleSubmit}>
        <label>
          Your name
          <input
            type="text"
            name="name"
            autoComplete="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="How should we address you?"
            maxLength={80}
            required
          />
        </label>
        <label>
          Email address
          <input
            type="email"
            name="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            required
          />
        </label>
        <label>
          Password <span className="auth-hint">At least 8 characters</span>
          <input
            type="password"
            name="new-password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={8}
            maxLength={128}
            placeholder="Create a password"
            required
          />
        </label>
        <label>
          Confirm password
          <input
            type="password"
            name="confirm-password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            minLength={8}
            maxLength={128}
            placeholder="Enter the password again"
            required
          />
        </label>
        <button type="submit" className="auth-submit" disabled={submitting}>
          {submitting ? "Creating account..." : "Create account"}
        </button>
      </form>
    </AuthShell>
  );
}

export default Signup;
