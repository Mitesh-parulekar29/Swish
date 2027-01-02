// Sidebar preference: "expanded" (default) or "collapsed". Stored per browser so it survives refreshes and navigation.
export const SIDEBAR_STORAGE_KEY = "swish-sidebar-collapsed";

export function getStoredSidebarCollapsed() {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function applySidebarCollapsed(collapsed) {
  const next = Boolean(collapsed);
  document.documentElement.setAttribute(
    "data-sidebar",
    next ? "collapsed" : "expanded"
  );
  return next;
}

export function setSidebarCollapsed(collapsed) {
  const next = applySidebarCollapsed(collapsed);
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
  } catch {
    // Storage may be unavailable (private mode); the state still applies for this session.
  }
  return next;
}
