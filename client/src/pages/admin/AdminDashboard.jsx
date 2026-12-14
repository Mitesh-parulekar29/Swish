import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../features/auth/authContext";
import {
  getAdminReports,
  getAdminUsers,
  getCampusMembers,
  verifyAdminUser,
} from "../../features/admin/adminApi";
import AdminShell from "../../components/AdminShell";
import Avatar from "../../components/Avatar";

export default function AdminDashboard() {
  const { token, logout } = useAuth();
  const [stats, setStats] = useState({
    totalUsers: 0,
    pendingUsers: 0,
    pendingReports: 0,
    adminUsers: 0,
    rosterCount: 0,
  });
  const [pendingList, setPendingList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busyId, setBusyId] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;

    Promise.all([
      getAdminUsers(token, { limit: 1 }),
      getAdminUsers(token, { status: "pending", limit: 5 }),
      getAdminUsers(token, { role: "admin", limit: 1 }),
      getCampusMembers(token),
      getAdminReports(token, { status: "pending", limit: 1 }),
    ])
      .then(([allRes, pendingRes, adminRes, rosterRes, reportsRes]) => {
        if (!active) return;
        setStats({
          totalUsers: allRes.data.pagination.total,
          pendingUsers: pendingRes.data.pagination.total,
          pendingReports: reportsRes.data.pagination.total,
          adminUsers: adminRes.data.pagination.total,
          rosterCount: rosterRes.data.members.length,
        });
        setPendingList(pendingRes.data.users);
        setError("");
      })
      .catch((err) => {
        if (!active) return;
        if (err?.status === 401) {
          logout();
          return;
        }
        setError(err?.message || "Failed to load admin overview.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, logout, reloadKey]);

  async function handleQuickVerify(userId, approved) {
    if (busyId) return;
    setBusyId(userId);
    setError("");
    setFeedback("");
    try {
      const res = await verifyAdminUser(token, userId, approved);
      setFeedback(res.message || "Verification updated.");
      setReloadKey((k) => k + 1);
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setError(err?.message || "Failed to update user verification.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <AdminShell
      title="Admin Dashboard"
      subtitle="Monitor campus verification, reported content moderation, and user account status."
    >
      {loading ? (
        <div className="page-loading">Loading admin overview…</div>
      ) : error && stats.totalUsers === 0 && pendingList.length === 0 ? (
        <div className="admin-card">
          <p className="form-error" role="alert">{error}</p>
          <div className="button-row">
            <button
              type="button"
              className="primary-button"
              onClick={() => {
                setLoading(true);
                setError("");
                setReloadKey((k) => k + 1);
              }}
            >
              Retry
            </button>
          </div>
        </div>
      ) : (
        <>
          {error && <p className="form-error" role="alert">{error}</p>}
          {feedback && <p className="form-success">{feedback}</p>}

          <div className="admin-stats-grid">
            <Link to="/admin/users" className="admin-stat-card">
              <span>Total Users</span>
              <strong>{stats.totalUsers}</strong>
              <small>Manage accounts & activity</small>
            </Link>
            <Link to="/admin/users?status=pending" className="admin-stat-card">
              <span>Pending Verification</span>
              <strong>{stats.pendingUsers}</strong>
              <small>Review campus queue</small>
            </Link>
            <Link to="/admin/reports?status=pending" className="admin-stat-card">
              <span>Pending Reports</span>
              <strong>{stats.pendingReports}</strong>
              <small>Moderate reported content</small>
            </Link>
            <Link to="/admin/campus-members" className="admin-stat-card">
              <span>Active Campus Roster</span>
              <strong>{stats.rosterCount}</strong>
              <small>Pre-approved emails</small>
            </Link>
            <Link to="/admin/roles" className="admin-stat-card">
              <span>Administrators</span>
              <strong>{stats.adminUsers}</strong>
              <small>Provision admin accounts</small>
            </Link>
          </div>

          <div className="admin-card">
            <div className="admin-card-head">
              <div>
                <h2>Pending Campus Verification</h2>
                <p>Accounts awaiting administrator approval.</p>
              </div>
              <Link to="/admin/users" className="secondary-button">View all users</Link>
            </div>

            {pendingList.length === 0 ? (
              <p className="admin-empty-text">No pending verification requests right now.</p>
            ) : (
              <div className="admin-list">
                {pendingList.map((u) => (
                  <div className="admin-list-row" key={u.id}>
                    <div className="user-inline">
                      <Avatar user={u} size={40} />
                      <div>
                        <strong>{u.name} (@{u.username})</strong>
                        <span>{u.email} · {u.role}</span>
                      </div>
                    </div>
                    <div className="button-row">
                      <button
                        type="button"
                        className="primary-button"
                        disabled={busyId === u.id}
                        onClick={() => handleQuickVerify(u.id, true)}
                      >
                        {busyId === u.id ? "Working…" : "Approve"}
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={busyId === u.id}
                        onClick={() => handleQuickVerify(u.id, false)}
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </AdminShell>
  );
}
