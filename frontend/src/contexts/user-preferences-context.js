import { createContext, useContext } from "react";

export const UserPreferencesContext = createContext(null);

export function useUserPreferences() {
  const context = useContext(UserPreferencesContext);
  if (!context) {
    throw new Error(
      "useUserPreferences must be used inside UserPreferencesProvider."
    );
  }
  return context;
}
