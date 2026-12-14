import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../../features/auth/authContext";
import {
  getAdminUsers,
  suspendAdminUser,
  updateAdminUserRole,
  verifyAdminUser,
} from "../../features/admin/adminApi";
import AdminShell from "../../components/AdminShell";
import Avatar from "../../components/Avatar";

const PAGE_LIMIT = 15;

export default function AdminUsers() {
  const { token, user: me, logout } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const statusFilter = searchParams.get("status") || "";
  const roleFilter = searchParams.get("role") || "";
  const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10) || 1);

  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_LIMIT, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busyUserId, setBusyUserId] = useState("");
  const [pendingAction, setPendingAction] = useState(null);
  const [suspendReason, setSuspendReason] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;

    getAdminUsers(token, { status: statusFilter, role: roleFilter, page, limit: PAGE_LIMIT })
      .then((res) => {
        if (!active) return;
        setUsers(res.data.users);
        setPagination(res.data.pagination);
        setError("");
      })
      .catch((err) => {
        if (!active) return;
        if (err?.status === 401) {
          logout();
          return;
        }
        setError(err?.message || "Failed to load users.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, statusFilter, roleFilter, page, logout, reloadKey]);

  function updateFilters(next) {
    const updated = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(next)) {
      if (v) updated.set(k, String(v));
      else updated.delete(k);
    }
    setPendingAction(null);
    setSuspendReason("");
    setLoading(true);
    setSearchParams(updated);
  }

  async function executeVerify(targetUser, approved) {
    if (busyUserId) return;
    setBusyUserId(targetUser.id);
    setError("");
    setFeedback("");
    try {
      const res = await verifyAdminUser(token, targetUser.id, approved);
      setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? res.data.user : u)));
      setFeedback(res.message || "Verification status updated.");
      setPendingAction(null);
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setError(err?.message || "Failed to update verification status.");
    } finally {
      setBusyUserId("");
    }
  }

  async function executeRoleChange(targetUser, nextRole) {
    if (busyUserId) return;
    setBusyUserId(targetUser.id);
    setError("");
    setFeedback("");
    try {
      const res = await updateAdminUserRole(token, targetUser.id, nextRole);
      setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? res.data.user : u)));
      setFeedback(`Updated @${targetUser.username} role to ${nextRole}.`);
      setPendingAction(null);
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setError(err?.message || "Failed to update user role.");
    } finally {
      setBusyUserId("");
    }
  }

  async function executeSuspend(targetUser, suspended) {
    if (busyUserId) return;
    setBusyUserId(targetUser.id);
    setError("");
    setFeedback("");
    try {
      const res = await suspendAdminUser(token, targetUser.id, {
        suspended,
        reason: suspended ? suspendReason.trim() : "",
      });
      setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? res.data.user : u)));
      setFeedback(res.message || "Account status updated.");
      setPendingAction(null);
      setSuspendReason("");
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setError(err?.message || "Failed to update account status.");
    } finally {
      setBusyUserId("");
    }
  }

  const totalPages = Math.max(1, Math.ceil((pagination.total || 0) / PAGE_LIMIT));

  return (
    <AdminShell
      title="User Management"
      subtitle="Filter campus accounts, manage verification, suspend or reinstate accounts, and update roles."
    >
      <div className="admin-toolbar">
        <div className="admin-filters">
          <label>
            Status
            <select
              value={statusFilter}
              onChange={(e) => updateFilters({ status: e.target.value, page: "1" })}
            >
              <option value="">All statuses</option>
              <option value="pending">Pending</option>
              <option value="verified">Verified</option>
              <option value="rejected">Rejected</option>
              <option value="suspended">Suspended</option>
            </select>
          </label>

          <label>
            Role
            <select
              value={roleFilter}
              onChange={(e) => updateFilters({ role: e.target.value, page: "1" })}
            >
              <option value="">All roles</option>
              <option value="student">Student</option>
              <option value="faculty">Faculty</option>
              <option value="admin">Admin</option>
            </select>
          </label>
        </div>

        <span className="admin-count-note">
          {pagination.total} {pagination.total === 1 ? "user" : "users"}
        </span>
      </div>

      {error && (
        <div className="admin-banner-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              setLoading(true);
              setError("");
              setReloadKey((k) => k + 1);
            }}
          >
            Refresh
          </button>
        </div>
      )}
      {feedback && <p className="form-success">{feedback}</p>}

      {loading ? (
        <div className="page-loading">Loading users…</div>
      ) : users.length === 0 ? (
        <div className="admin-card">
          <p className="admin-empty-text">No users match the selected filters.</p>
        </div>
      ) : (
        <div className="admin-card">
          <div className="admin-list">
            {users.map((u) => {
              const isSelf = u.id === me?.id;
              const isBusy = busyUserId === u.id;
              const confirmingThis = pendingAction?.userId === u.id;

              return (
                <div className="admin-user-item" key={u.id}>
                  <div className="admin-user-main">
                    <div className="user-inline">
                      <Avatar user={u} size={44} />
                      <div>
                        <strong>{u.name}</strong>
                        <span>@{u.username} · {u.email}</span>
                      </div>
                    </div>

                    <div className="admin-badges">
                      <span className={`status-pill status-${u.verificationStatus}`}>
                        {u.isVerified ? "verified" : u.verificationStatus}
                      </span>
                      <span className="profile-role-badge">{u.role}</span>
                      {u.isSuspended && <span className="status-pill status-rejected">suspended</span>}
                      {(u.department || u.course || u.batch) && (
                        <span className="admin-meta-text">
                          {[u.department, u.course, u.batch].filter(Boolean).join(" · ")}
                        </span>
                      )}
                      {u.lastActiveAt && (
                        <span className="admin-meta-text">
                          Last active: {new Date(u.lastActiveAt).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                    {u.isSuspended && u.suspendedReason && (
                      <p className="admin-meta-text">Suspension reason: {u.suspendedReason}</p>
                    )}
                  </div>

                  <div className="admin-user-actions">
                    {!u.isVerified && (
                      <button
                        type="button"
                        className="primary-button"
                        disabled={isBusy}
                        onClick={() => executeVerify(u, true)}
                      >
                        {isBusy ? "Working…" : "Verify"}
                      </button>
                    )}

                    {!isSelf && u.verificationStatus !== "rejected" && (
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={isBusy}
                        onClick={() =>
                          setPendingAction({
                            type: "reject",
                            userId: u.id,
                            username: u.username,
                          })
                        }
                      >
                        Reject
                      </button>
                    )}

                    {!isSelf && (
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={isBusy}
                        onClick={() => {
                          setSuspendReason("");
                          setPendingAction({
                            type: u.isSuspended ? "unsuspend" : "suspend",
                            userId: u.id,
                            username: u.username,
                          });
                        }}
                      >
                        {u.isSuspended ? "Unsuspend" : "Suspend"}
                      </button>
                    )}

                    <label className="inline-role-label">
                      <span>Role</span>
                      <select
                        aria-label={`Role for ${u.username}`}
                        value={u.role}
                        disabled={isBusy || isSelf}
                        title={isSelf ? "You cannot demote your own administrator account" : "Change user role"}
                        onChange={(e) => {
                          const nextRole = e.target.value;
                          if (nextRole === u.role) return;
                          setPendingAction({
                            type: "role",
                            userId: u.id,
                            username: u.username,
                            currentRole: u.role,
                            nextRole,
                          });
                        }}
                      >
                        <option value="student">student</option>
                        <option value="faculty">faculty</option>
                        <option value="admin">admin</option>
                      </select>
                    </label>
                  </div>

                  {confirmingThis && (
                    <div className="admin-confirm-bar" role="region" aria-label="Confirm action">
                      <div className="admin-confirm-content">
                        <span>
                          {pendingAction.type === "role"
                            ? `Confirm changing @${pendingAction.username} from "${pendingAction.currentRole}" to "${pendingAction.nextRole}"? This will end their active session.`
                            : pendingAction.type === "suspend"
                              ? `Confirm suspending @${pendingAction.username}? They will be logged out immediately.`
                              : pendingAction.type === "unsuspend"
                                ? `Confirm reinstating @${pendingAction.username}?`
                                : `Confirm rejecting verification for @${pendingAction.username}?`}
                        </span>
                        {pendingAction.type === "suspend" && (
                          <input
                            type="text"
                            value={suspendReason}
                            onChange={(e) => setSuspendReason(e.target.value)}
                            placeholder="Optional suspension reason"
                            maxLength={300}
                            className="admin-inline-input"
                          />
                        )}
                      </div>
                      <div className="button-row">
                        <button
                          type="button"
                          className="primary-button"
                          disabled={isBusy}
                          onClick={() => {
                            if (pendingAction.type === "role") {
                              executeRoleChange(u, pendingAction.nextRole);
                            } else if (pendingAction.type === "suspend") {
                              executeSuspend(u, true);
                            } else if (pendingAction.type === "unsuspend") {
                              executeSuspend(u, false);
                            } else {
                              executeVerify(u, false);
                            }
                          }}
                        >
                          {isBusy ? "Applying…" : "Confirm"}
                        </button>
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={isBusy}
                          onClick={() => {
                            setPendingAction(null);
                            setSuspendReason("");
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="admin-pagination">
              <button
                type="button"
                className="secondary-button"
                disabled={page <= 1}
                onClick={() => updateFilters({ page: String(page - 1) })}
              >
                Previous
              </button>
              <span>Page {page} of {totalPages}</span>
              <button
                type="button"
                className="secondary-button"
                disabled={page >= totalPages}
                onClick={() => updateFilters({ page: String(page + 1) })}
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}
    </AdminShell>
  );
}
