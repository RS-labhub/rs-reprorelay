"use client";

import { useSyncExternalStore } from "react";
import { readTheme, subscribeTheme, toggleTheme, type Theme } from "@/lib/ui/theme";
import { Icon } from "./icon";

const serverTheme = (): Theme => "light";

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribeTheme, readTheme, serverTheme);
  return <button type="button" className="theme-toggle" onClick={toggleTheme} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}><Icon name={theme === "dark" ? "sun" : "moon"} /><span>{theme === "dark" ? "Light theme" : "Dark theme"}</span></button>;
}
