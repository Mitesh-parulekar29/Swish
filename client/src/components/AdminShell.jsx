import { NavLink } from "react-router-dom";

const adminTabs = [
  ["/admin", "Overview", true],
  ["/admin/users", "Users", false],
  ["/admin/reports", "Moderation", false],
  ["/admin/campus-members", "Campus Roster", false],
  ["/admin/roles", "Admin Provisioning", false],
];

export default function AdminShell({ title, subtitle, children }) {
  return (
    <section className="page admin-page">
      <header className="admin-header">
        <div>
          <p className="admin-eyebrow">Administrator Console</p>
          <h1>{title}</h1>
          {subtitle && <p className="admin-subtitle">{subtitle}</p>}
        </div>
        <nav className="admin-tabs" aria-label="Admin sections">
          {adminTabs.map(([to, label, exact]) => (
            <NavLink
              key={to}
              to={to}
              end={exact}
              className={({ isActive }) => `admin-tab ${isActive ? "active" : ""}`}
            >
              {label}
            </NavLink>
          ))}
        </nav>
      </header>
      {children}
    </section>
  );
}
