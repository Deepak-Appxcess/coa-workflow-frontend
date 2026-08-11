import { theme as antdTheme, type ThemeConfig } from "antd";
import type { ThemeName } from "./theme";

/**
 * One antd theme for every screen — workspace, staff sign-in, admin sign-in —
 * so brand colour, radius, and control sizing cannot drift apart between the
 * screen someone signs in on and the one they land on.
 */
export const buildAntdTheme = (theme: ThemeName): ThemeConfig => ({
  algorithm: theme === "dark" ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
  token: {
    colorPrimary: "#6366f1",
    colorSuccess: "#10b981",
    colorWarning: "#f59e0b",
    colorError: "#ef4444",
    colorInfo: "#3b82f6",
    borderRadius: 10,
    fontFamily: "var(--font-geist-sans), Arial, sans-serif",
  },
  components: {
    Button: {
      controlHeight: 38,
      paddingInline: 20,
    },
    Table: {
      headerBg: theme === "dark" ? "#1f2937" : "#f9fafb",
      headerColor: theme === "dark" ? "#f3f4f6" : "#1f2937",
    },
    Card: {
      headerBg: theme === "dark" ? "#1e293b" : "#f8fafc",
    },
  },
});
