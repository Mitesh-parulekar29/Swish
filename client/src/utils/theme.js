// Theme preference: "light" or "dark". Stored per browser so it survives refreshes and sessions.
export const THEME_STORAGE_KEY = "swish-theme";
export const THEMES = ["light", "dark"];

export function getStoredTheme() {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return stored === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function applyTheme(theme) {
  const next = theme === "dark" ? "dark" : "light";
  const root = document.documentElement;
  root.setAttribute("data-theme", next);
  // Keeps native form controls and scrollbars in step with the chosen theme.
  root.style.colorScheme = next;
  return next;
}

export function setTheme(theme) {
  const next = applyTheme(theme);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Storage may be unavailable (private mode); the theme still applies for this session.
  }
  return next;
}
