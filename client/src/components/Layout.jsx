import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../features/auth/authContext";
import { getUnreadNotificationCount } from "../features/notifications/notificationsApi";
import {
  getStoredSidebarCollapsed,
  setSidebarCollapsed as persistSidebarCollapsed,
} from "../utils/sidebar";
import SocialIcon from "./SocialIcon";
import SwishLogo from "./SwishLogo";
import Avatar from "./Avatar";
import "./Social.css";

const links = [
  ["/home", "home", "Home"],
  ["/explore", "compass", "Explore"],
  ["/search", "search", "Search"],
  ["/messages", "message", "Messages"],
  ["/notifications", "bell", "Notifications"],
  ["/create", "plus", "Create"],
  ["/profile", "user", "Profile"],
];

export default function Layout() {
  const { user, token, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const routeHistory = useRef([location.pathname]);
  const isAdmin = user?.role === "admin";
  const [unreadCount, setUnreadCount] = useState(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() =>
    getStoredSidebarCollapsed()
  );

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => persistSidebarCollapsed(!prev));
  };

  useEffect(() => {
    if (!token) {
      return;
    }

    let cancelled = false;
    const loadUnreadCount = () => {
      getUnreadNotificationCount(token)
        .then((res) => {
          if (!cancelled) {
            setUnreadCount(Number(res?.data?.unreadCount || 0));
          }
        })
        .catch((err) => {
          if (cancelled) return;
          if (err?.status === 401) {
            logout();
          }
        });
    };

    loadUnreadCount();
    window.addEventListener("swish:notifications-updated", loadUnreadCount);
    return () => {
      cancelled = true;
      window.removeEventListener("swish:notifications-updated", loadUnreadCount);
    };
  }, [token, location.pathname, logout]);

  const displayedUnread = token ? unreadCount : 0;
  const unreadLabel = displayedUnread > 99 ? "99+" : String(displayedUnread);
  useEffect(() => {
    const routes = routeHistory.current;
    if (routes.length > 1 && routes[routes.length - 2] === location.pathname) {
      routes.pop();
    } else if (routes[routes.length - 1] !== location.pathname) {
      routes.push(location.pathname);
    }
  }, [location.pathname]);

  const goBack = () => {
    const routes = routeHistory.current;
    if (routes.length > 1) {
      routes.pop();
      navigate(routes[routes.length - 1]);
    } else {
      navigate("/home");
    }
  };

  return (
    <div className="social-app">
      <a href="#main-content" className="skip-link">Skip to main content</a>
      <header className="app-header mobile-header">
        <div className="app-header-leading mobile-header-leading">
          <button
            type="button"
            className="sidebar-toggle"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!sidebarCollapsed}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <SocialIcon name="menu" size={22} />
          </button>
          <button type="button" className="mobile-back-button" onClick={goBack} aria-label="Go back">
            <SocialIcon name="back" size={21} />
          </button>
          <NavLink to="/home" className="brand" aria-label="Swish home">
            <SwishLogo height={24} className="brand-logo" decorative />
          </NavLink>
        </div>
        <div className="mobile-header-actions">
          <NavLink
            to="/notifications"
            className="mobile-bell-link"
            title="Notifications"
            aria-label={displayedUnread > 0 ? `Notifications (${displayedUnread} unread)` : "Notifications"}
          >
            <SocialIcon name="bell" size={22} />
            {displayedUnread > 0 && (
              <span className="nav-badge nav-badge-compact" aria-hidden="true">{unreadLabel}</span>
            )}
          </NavLink>
          {isAdmin && (
            <NavLink to="/admin" title="Admin Dashboard" aria-label="Admin Dashboard">
              <SocialIcon name="shield" size={22} />
            </NavLink>
          )}
          <NavLink to="/profile" title="Your profile" aria-label="Your profile"><Avatar user={user} size={30} /></NavLink>
          <button type="button" className="mobile-logout-button" onClick={logout} aria-label="Log out" title="Log out">
            <SocialIcon name="logout" size={18} /><span>Log out</span>
          </button>
        </div>
      </header>
      <aside className="social-sidebar">
        <nav aria-label="Primary navigation">
          {links.map(([to, icon, label]) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/profile"}
              aria-label={
                to === "/notifications" && displayedUnread > 0
                  ? `${label} (${displayedUnread} unread)`
                  : label
              }
              title={sidebarCollapsed ? undefined : label}
              data-tooltip={sidebarCollapsed ? label : undefined}
              className={({ isActive }) => `social-nav ${isActive ? "active" : ""}`}
            >
              <SocialIcon name={icon} size={23} />
              <span className="social-nav-label">{label}</span>
              {to === "/notifications" && displayedUnread > 0 && (
                <span className="nav-badge" aria-hidden="true">
                  {unreadLabel}
                </span>
              )}
            </NavLink>
          ))}
          {isAdmin && (
            <NavLink
              to="/admin"
              aria-label="Admin"
              title={sidebarCollapsed ? undefined : "Admin"}
              data-tooltip={sidebarCollapsed ? "Admin" : undefined}
              className={({ isActive }) => `social-nav ${isActive ? "active" : ""}`}
            >
              <SocialIcon name="shield" size={23} />
              <span className="social-nav-label">Admin</span>
            </NavLink>
          )}
        </nav>
        <div className="sidebar-bottom">
          <NavLink
            to="/settings"
            aria-label="Settings"
            title={sidebarCollapsed ? undefined : "Settings"}
            data-tooltip={sidebarCollapsed ? "Settings" : undefined}
            className={({ isActive }) => `social-nav ${isActive ? "active" : ""}`}
          >
            <SocialIcon name="menu" size={23} />
            <span className="social-nav-label">Settings</span>
          </NavLink>
          <button
            type="button"
            className="social-nav logout-button"
            onClick={logout}
            aria-label="Log out"
            title={sidebarCollapsed ? undefined : "Log out"}
            data-tooltip={sidebarCollapsed ? "Log out" : undefined}
          >
            <Avatar user={user} size={25} />
            <span className="social-nav-label">Log out</span>
          </button>
        </div>
      </aside>
      <main id="main-content" className="social-main">
        <div className="desktop-page-toolbar">
          <button type="button" className="app-back-button" onClick={goBack}>
            <SocialIcon name="back" size={18} /> Back
          </button>
        </div>
        <Outlet key={location.pathname} />
      </main>
      <nav className="mobile-nav" aria-label="Mobile navigation">
        {[links[0], links[1], links[2], links[3], links[5]].map(([to, icon, label]) => (
          <NavLink key={to} to={to} title={label} aria-label={label}><SocialIcon name={icon} size={22} /></NavLink>
        ))}
        {isAdmin && <NavLink to="/admin" title="Admin" aria-label="Admin"><SocialIcon name="shield" size={22} /></NavLink>}
        <NavLink to="/profile" title="Profile" aria-label="Your profile"><Avatar user={user} size={25} /></NavLink>
      </nav>
    </div>
  );
}
