"use client";

import React from "react";
import { Button, Tooltip } from "antd";
import { MoonOutlined, SunOutlined } from "@ant-design/icons";
import { useTheme } from "../context/ThemeContext";

/**
 * The light/dark switch.
 *
 * Shared by both sign-in doors so the icon, the wording, and the accessible name
 * are identical wherever someone meets it. (The workspace header still has its
 * own inline copy, predating this one.)
 */
export const ThemeToggle: React.FC<{ className?: string }> = ({ className }) => {
  const { theme, toggleTheme } = useTheme();
  const label = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";

  return (
    <Tooltip title={label}>
      <Button
        type="text"
        shape="circle"
        aria-label={label}
        className={className}
        onClick={toggleTheme}
        icon={
          theme === "dark" ? (
            <SunOutlined className="text-lg text-amber-400" />
          ) : (
            <MoonOutlined className="text-lg text-slate-500" />
          )
        }
      />
    </Tooltip>
  );
};
