/**
 * Where the light/dark choice lives, and how it reaches the page.
 *
 * Deliberately a plain module with no `"use client"`: the root layout is a
 * Server Component and imports `themeBootstrapScript` from here. Anything a
 * server file needs from the theme belongs in this file rather than in
 * `ThemeContext`.
 */

export type ThemeName = "light" | "dark";

/** localStorage key holding the user's choice. */
export const THEME_STORAGE_KEY = "coa.theme";

/** The class Tailwind's `dark:` variants key off — see `darkMode: "class"`. */
const DARK_CLASS = "dark";

const isThemeName = (v: unknown): v is ThemeName => v === "light" || v === "dark";

/** The saved choice, or null when nothing is saved or storage is unavailable. */
export const readStoredTheme = (): ThemeName | null => {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeName(saved) ? saved : null;
  } catch {
    return null;
  }
};

export const storeTheme = (theme: ThemeName): void => {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Private browsing with storage blocked — the choice just won't outlive the tab.
  }
};

export const applyThemeClass = (theme: ThemeName): void => {
  document.documentElement.classList.toggle(DARK_CLASS, theme === "dark");
};

/**
 * Runs synchronously in `<head>`, before the browser paints.
 *
 * React cannot do this job: it only learns the saved preference after hydration,
 * and by then someone who picked dark has already been shown a white screen.
 * Keep it in step with `readStoredTheme` — both read the same key.
 */
export const themeBootstrapScript = `(function(){try{var t=window.localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY
)});document.documentElement.classList.toggle(${JSON.stringify(DARK_CLASS)},t===${JSON.stringify(
  "dark"
)})}catch(e){}})()`;
