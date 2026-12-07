import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import AuthShell from "../components/AuthShell";
import { useAuth } from "../contexts/useAuth";
import { verifyEmail } from "../services/api";

function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const { refreshSession, user } = useAuth();
  const token = searchParams.get("token");
  const requestRef = useRef(null);
  const [result, setResult] = useState(null);
  const status = !token
    ? "error"
    : result?.token === token
      ? result.status
      : "loading";
  const sessionRefreshFailed =
    result?.token === token && result.sessionRefreshFailed;

  useEffect(() => {
    if (!token) return undefined;

    if (requestRef.current?.token !== token) {
      requestRef.current = { token, promise: verifyEmail(token) };
    }

    window.history.replaceState(
      window.history.state,
      "",
      `${location.pathname}${location.hash}`
    );

    let active = true;
    requestRef.current.promise
      .then(async () => {
        if (!active) return;
        setResult({
          token,
          status: "verified",
          sessionRefreshFailed: false,
        });
        try {
          await refreshSession();
        } catch (sessionError) {
          if (active && sessionError.response?.status !== 401) {
            setResult({
              token,
              status: "verified",
              sessionRefreshFailed: true,
            });
          }
        }
      })
      .catch(() => {
        if (active) {
          setResult({
            token,
            status: "error",
            sessionRefreshFailed: false,
          });
        }
      });

    return () => {
      active = false;
    };
  }, [token, location.pathname, location.hash, refreshSession]);

  const footer = user
    ? <>Return to your <Link to="/dashboard">dashboard</Link>.</>
    : <>Continue to <Link to="/login">sign in</Link>.</>;

  return (
    <AuthShell
      heading="Verify Your Email"
      intro="Confirm your email address to enable email notifications."
      footer={footer}
    >
      {status === "loading" && (
        <p role="status">Verifying your email address...</p>
      )}
      {status === "verified" && (
        <div className="auth-success" role="status">
          <p>Your email address is verified.</p>
          {sessionRefreshFailed && (
            <p>Please sign in again to refresh your account status.</p>
          )}
        </div>
      )}
      {status === "error" && (
        <p className="auth-error" role="alert">
          This link is invalid, expired, or already used. Sign in to request a
          new verification email.
        </p>
      )}
    </AuthShell>
  );
}

export default VerifyEmail;
