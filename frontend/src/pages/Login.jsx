import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/useAuth";
import AuthShell from "../components/AuthShell";

function Login() {
  const { login, loading, sessionError, user } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!loading && user) return <Navigate to="/dashboard" replace />;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      await login(email, password);
      navigate("/dashboard", { replace: true });
    } catch (requestError) {
      setError(
        requestError.response?.data?.error ||
          "Could not sign in. Check your connection and try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      heading="Welcome Back"
      intro="Sign in to see your air quality dashboard and saved health settings."
      footer={
        <>
          New to AIGuard? <Link to="/signup">Create an account</Link>
          <Link className="auth-intro-link" to="/intro">Explore the introduction</Link>
        </>
      }
    >
      {(error || sessionError) && (
        <p className="auth-error" role="alert">{error || sessionError}</p>
      )}
      <form className="auth-form" onSubmit={handleSubmit}>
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
          Password
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Enter your password"
            required
          />
          <span className="auth-forgot-password">
            <Link to="/forgot-password">Forgot Password?</Link>
          </span>
        </label>
        <button type="submit" className="auth-submit" disabled={submitting}>
          {submitting ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </AuthShell>
  );
}

export default Login;
