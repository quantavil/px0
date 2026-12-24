// Shared by the Worker (renders data-theme) and the browser (toggles it).
export type Theme = "light" | "dim";

export const THEME_COOKIE = "px0_theme";

/** Each theme's page background, for <meta name="theme-color">. */
export const THEME_COLORS: Record<Theme, string> = {
  light: "#f7f5f0",
  dim: "#1e2129",
};

export const parseTheme = (value: string | undefined): Theme =>
  value === "dim" ? "dim" : "light";

export const colorScheme = (theme: Theme) =>
  theme === "dim" ? "dark" : "light";

export const toggleLabel = (theme: Theme) =>
  theme === "dim" ? "Switch to light theme" : "Switch to dim theme";
