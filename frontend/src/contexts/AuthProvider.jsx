import { useCallback, useEffect, useMemo, useState } from "react";
import { AuthContext } from "./auth-context";
import {
  getAuthSession,
  login as loginRequest,
  logout as logoutRequest,
  signup as signupRequest,
} from "../services/api";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");

  useEffect(() => {
    let active = true;
    getAuthSession()
      .then((response) => {
        if (active) setUser(response.data.user);
      })
      .catch((error) => {
        if (error.response?.status === 401) {
          if (active) {
            setUser(null);
            setSessionError("");
          }
          return;
        }
        console.error("Could not check the sign-in session:", error);
        if (active) setSessionError("Could not connect to the account service.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (email, password) => {
    const response = await loginRequest(email, password);
    setUser(response.data.user);
    setSessionError("");
  }, []);

  const refreshSession = useCallback(async () => {
    const response = await getAuthSession();
    setUser(response.data.user);
    setSessionError("");
    return response.data.user;
  }, []);

  const signup = useCallback(async (name, email, password) => {
    const response = await signupRequest(name, email, password);
    setUser(response.data.user);
    setSessionError("");
  }, []);

  const logout = useCallback(async () => {
    await logoutRequest();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      sessionError,
      login,
      signup,
      logout,
      refreshSession,
    }),
    [user, loading, sessionError, login, signup, logout, refreshSession]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
