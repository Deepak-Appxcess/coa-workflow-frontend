"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { applyThemeClass, readStoredTheme, storeTheme, type ThemeName } from "../lib/theme";

interface ThemeContextType {
  theme: ThemeName;
  setTheme: (theme: ThemeName) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

/**
 * The light/dark preference, owned above the auth gate.
 *
 * It used to live in `AppContext`, which only mounts once someone is signed in —
 * so the sign-in screens had no theme to read and were hard-coded dark. Sitting
 * here, a choice made on the admin sign-in page is the same choice the workspace
 * opens with.
 */
export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // The server render and the first client render both say light, so hydration
  // matches; the saved preference is adopted in the effect below. Nothing flashes
  // in between because the inline script in `<head>` has already put the `dark`
  // class — and therefore the right background — on the page.
  const [theme, setThemeState] = useState<ThemeName>("light");

  useEffect(() => {
    const saved = readStoredTheme();
    if (saved) setThemeState(saved);
  }, []);

  useEffect(() => {
    applyThemeClass(theme);
  }, [theme]);

  const setTheme = useCallback((next: ThemeName) => {
    setThemeState(next);
    storeTheme(next);
  }, []);

  const toggleTheme = useCallback(
    () => setTheme(theme === "dark" ? "light" : "dark"),
    [theme, setTheme]
  );

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within a ThemeProvider");
  return ctx;
};
