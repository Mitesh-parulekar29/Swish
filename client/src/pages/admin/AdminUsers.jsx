import { Fragment, useEffect, useMemo, useState } from "react";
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
import SocialIcon from "../../components/SocialIcon";
import "./AdminUsers.css";

const PAGE_LIMIT = 15;
const SEARCH_BATCH_LIMIT = 100;
const MAX_SEARCH_PAGES = 10;

function formatLastActive(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatLastActiveTitle(value) {
  if (!value) return "No activity recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "No activity recorded";
  return date.toLocaleString();
}

function matchesSearch(user, rawQuery) {
  const normalized = rawQuery.trim().toLowerCase();
  if (!normalized) return true;
  const withoutAt = normalized.startsWith("@") ? normalized.slice(1) : normalized;
  const name = (user.name || "").toLowerCase();
  const username = (user.username || "").toLowerCase();
  const email = (user.email || "").toLowerCase();
  return (
    name.includes(normalized) ||
    username.includes(withoutAt) ||
    email.includes(normalized)
  );
}

export default function AdminUsers() {
  const { token, user: me, logout } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const statusFilter = searchParams.get("status") || "";
  const roleFilter = searchParams.get("role") || "";
  const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10) || 1);

  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_LIMIT, total: 0 });
  const [searchQuery, setSearchQuery] = useState("");
  const [searchPage, setSearchPage] = useState(1);
  const [searchPool, setSearchPool] = useState({ key: "", users: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busyUserId, setBusyUserId] = useState("");
  const [pendingAction, setPendingAction] = useState(null);
  const [suspendReason, setSuspendReason] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const trimmedSearch = searchQuery.trim();
  const hasSearch = Boolean(trimmedSearch);
  const poolKey = `${statusFilter}|${roleFilter}|${reloadKey}`;

  useEffect(() => {
    if (!token || hasSearch) return undefined;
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
  }, [token, statusFilter, roleFilter, page, logout, reloadKey, hasSearch]);

  useEffect(() => {
    if (!token || !hasSearch || searchPool.key === poolKey) return undefined;
    let active = true;

    async function loadSearchPool() {
      try {
        const collected = [];
        let currentPage = 1;
        let total = 0;

        while (currentPage <= MAX_SEARCH_PAGES) {
          const res = await getAdminUsers(token, {
            status: statusFilter,
            role: roleFilter,
            page: currentPage,
            limit: SEARCH_BATCH_LIMIT,
          });
          if (!active) return;
          const batch = res.data.users || [];
          total = res.data.pagination?.total ?? collected.length + batch.length;
          collected.push(...batch);
          if (collected.length >= total || batch.length < SEARCH_BATCH_LIMIT) {
            break;
          }
          currentPage += 1;
        }

        if (!active) return;
        setSearchPool({ key: poolKey, users: collected, total });
        setError("");
      } catch (err) {
        if (!active) return;
        if (err?.status === 401) {
          logout();
          return;
        }
        setError(err?.message || "Failed to search users.");
      } finally {
        if (active) setLoading(false);
      }
    }

    loadSearchPool();

    return () => {
      active = false;
    };
  }, [token, hasSearch, poolKey, searchPool.key, statusFilter, roleFilter, logout]);

  const filteredSearchUsers = useMemo(() => {
    if (!hasSearch) return [];
    const source = searchPool.key === poolKey ? searchPool.users : users;
    return source.filter((u) => matchesSearch(u, trimmedSearch));
  }, [hasSearch, searchPool, poolKey, users, trimmedSearch]);

  const activeTotal = hasSearch ? filteredSearchUsers.length : pagination.total || 0;
  const totalPages = Math.max(1, Math.ceil(activeTotal / PAGE_LIMIT));
  const currentPage = hasSearch ? Math.min(searchPage, totalPages) : page;

  const displayedUsers = useMemo(() => {
    if (!hasSearch) return users;
    const start = (currentPage - 1) * PAGE_LIMIT;
    return filteredSearchUsers.slice(start, start + PAGE_LIMIT);
  }, [hasSearch, users, filteredSearchUsers, currentPage]);

  const isLoading = loading || (hasSearch && searchPool.key !== poolKey && !error);

  function syncUpdatedUser(updatedUser) {
    setUsers((prev) => prev.map((u) => (u.id === updatedUser.id ? updatedUser : u)));
    setSearchPool((prev) =>
      prev.users.length
        ? { ...prev, users: prev.users.map((u) => (u.id === updatedUser.id ? updatedUser : u)) }
        : prev
    );
  }

  function updateFilters(next) {
    const updated = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(next)) {
      if (v) updated.set(k, String(v));
      else updated.delete(k);
    }
    setPendingAction(null);
    setSuspendReason("");
    setSearchPage(1);
    setLoading(true);
    setSearchParams(updated);
  }

  function handleSearchChange(value) {
    const wasEmpty = !searchQuery.trim();
    const willHaveSearch = Boolean(value.trim());
    setSearchQuery(value);
    setSearchPage(1);
    setPendingAction(null);
    setSuspendReason("");
    if (willHaveSearch && searchPool.key !== poolKey) {
      setLoading(true);
    } else if (!willHaveSearch && !wasEmpty) {
      setLoading(true);
    }
  }

  function handlePageChange(nextPage) {
    setPendingAction(null);
    setSuspendReason("");
    if (hasSearch) {
      setSearchPage(nextPage);
    } else {
      updateFilters({ page: String(nextPage) });
    }
  }

  async function executeVerify(targetUser, approved) {
    if (busyUserId) return;
    setBusyUserId(targetUser.id);
    setError("");
    setFeedback("");
    try {
      const res = await verifyAdminUser(token, targetUser.id, approved);
      syncUpdatedUser(res.data.user);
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
      syncUpdatedUser(res.data.user);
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
      syncUpdatedUser(res.data.user);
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

  const countLabel = hasSearch
    ? `${activeTotal} of ${searchPool.key === poolKey ? searchPool.total : pagination.total} users`
    : `${activeTotal} ${activeTotal === 1 ? "user" : "users"}`;

  return (
    <AdminShell
      title="User Management"
      subtitle="Filter campus accounts, manage verification, suspend or reinstate accounts, and update roles."
    >
      <div className="admin-users-toolbar">
        <div className="admin-users-controls">
          <div className="admin-users-search-wrap">
            <label htmlFor="admin-users-search" className="admin-users-filter-label">
              Search
            </label>
            <div className="admin-users-search-field">
              <span className="admin-users-search-icon" aria-hidden="true">
                <SocialIcon name="search" size={16} />
              </span>
              <input
                id="admin-users-search"
                type="search"
                className="admin-users-search-input"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Name, username, or email…"
                aria-label="Search users by name, username, or email"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="admin-users-search-clear"
                  onClick={() => handleSearchChange("")}
                  aria-label="Clear search"
                  title="Clear search"
                >
                  ×
                </button>
              )}
            </div>
          </div>

          <label className="admin-users-filter-label">
            Status
            <select
              className="admin-users-filter-select"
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

          <label className="admin-users-filter-label">
            Role
            <select
              className="admin-users-filter-select"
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

        <span className="admin-users-count" aria-live="polite">
          {countLabel}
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

      {feedback && (
        <div className="admin-users-feedback" role="status">
          <span>{feedback}</span>
          <button
            type="button"
            className="admin-users-feedback-close"
            onClick={() => setFeedback("")}
            aria-label="Dismiss notification"
          >
            ×
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="page-loading">Loading users…</div>
      ) : displayedUsers.length === 0 ? (
        <div className="admin-users-card admin-users-empty-card">
          <p className="admin-empty-text">
            {hasSearch
              ? `No users match "${trimmedSearch}" with the selected filters.`
              : "No users match the selected filters."}
          </p>
          {(hasSearch || statusFilter || roleFilter) && (
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setSearchQuery("");
                setSearchPage(1);
                updateFilters({ status: "", role: "", page: "1" });
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <div className="admin-users-card">
          <div className="admin-users-table-wrap">
            <table className="admin-users-table" aria-label="Campus users">
              <colgroup>
                <col className="admin-users-col-user" />
                <col className="admin-users-col-account" />
                <col className="admin-users-col-status" />
                <col className="admin-users-col-role" />
                <col className="admin-users-col-academic" />
                <col className="admin-users-col-active" />
                <col className="admin-users-col-actions" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">User</th>
                  <th scope="col">Account</th>
                  <th scope="col">Status</th>
                  <th scope="col">Role</th>
                  <th scope="col" className="admin-users-th-academic">
                    Department{" "}
                    <span className="admin-users-th-sub">&amp; Academic</span>
                  </th>
                  <th scope="col">
                    Last{" "}
                    <span className="admin-users-th-sub">Active</span>
                  </th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {displayedUsers.map((u) => {
                  const isSelf = u.id === me?.id;
                  const isBusy = busyUserId === u.id;
                  const confirmingThis = pendingAction?.userId === u.id;
                  const academicSecondary = [u.course, u.batch].filter(Boolean).join(" · ");
                  const verificationLabel = u.isVerified ? "verified" : u.verificationStatus;

                  return (
                    <Fragment key={u.id}>
                      <tr className={`admin-users-row ${confirmingThis ? "is-confirming" : ""}`}>
                        <td data-label="User">
                          <div className="admin-users-identity">
                            <Avatar user={u} size={36} />
                            <div className="admin-users-identity-text">
                              <div className="admin-users-name-row">
                                <span className="admin-users-name" title={u.name}>
                                  {u.name}
                                </span>
                                {isSelf && <span className="admin-users-self-tag">You</span>}
                              </div>
                              <span className="admin-users-username" title={`@${u.username}`}>
                                @{u.username}
                              </span>
                            </div>
                          </div>
                        </td>

                        <td data-label="Account">
                          <span className="admin-users-email" title={u.email || ""}>
                            {u.email || "—"}
                          </span>
                        </td>

                        <td data-label="Status">
                          <div className="admin-users-status-stack">
                            <div className="admin-users-pills">
                              <span className={`status-pill admin-users-badge status-${verificationLabel}`}>
                                {verificationLabel}
                              </span>
                              {u.isSuspended && (
                                <span
                                  className="status-pill admin-users-badge status-rejected"
                                  title={
                                    u.suspendedReason
                                      ? `Suspension reason: ${u.suspendedReason}`
                                      : "Account suspended"
                                  }
                                >
                                  suspended
                                </span>
                              )}
                            </div>
                            {u.isSuspended && u.suspendedReason && (
                              <span
                                className="admin-users-reason-note"
                                title={`Suspension reason: ${u.suspendedReason}`}
                              >
                                {u.suspendedReason}
                              </span>
                            )}
                          </div>
                        </td>

                        <td data-label="Role">
                          <select
                            className="admin-users-role-select"
                            aria-label={`Role for ${u.username}`}
                            value={u.role}
                            disabled={isBusy || isSelf}
                            title={
                              isSelf
                                ? "You cannot demote your own administrator account"
                                : "Change user role"
                            }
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
                            <option value="student">Student</option>
                            <option value="faculty">Faculty</option>
                            <option value="admin">Admin</option>
                          </select>
                        </td>

                        <td data-label="Department & Academic">
                          {u.department || academicSecondary ? (
                            <div className="admin-users-academic">
                              <span
                                className="admin-users-dept"
                                title={u.department || academicSecondary}
                              >
                                {u.department || academicSecondary}
                              </span>
                              {u.department && academicSecondary && (
                                <span className="admin-users-sub" title={academicSecondary}>
                                  {academicSecondary}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="admin-users-muted">—</span>
                          )}
                        </td>

                        <td data-label="Last Active">
                          <span
                            className="admin-users-date"
                            title={formatLastActiveTitle(u.lastActiveAt)}
                          >
                            {formatLastActive(u.lastActiveAt)}
                          </span>
                        </td>

                        <td data-label="Actions" className="admin-users-actions-cell">
                          <div className="admin-users-actions">
                            {!u.isVerified && (
                              <button
                                type="button"
                                className="admin-users-btn admin-users-btn-verify"
                                disabled={isBusy}
                                onClick={() => executeVerify(u, true)}
                              >
                                {isBusy ? "Working…" : "Verify"}
                              </button>
                            )}

                            {!isSelf && u.verificationStatus !== "rejected" && (
                              <button
                                type="button"
                                className="admin-users-btn admin-users-btn-reject"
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
                                className={`admin-users-btn ${
                                  u.isSuspended
                                    ? "admin-users-btn-unsuspend"
                                    : "admin-users-btn-suspend"
                                }`}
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

                            {isSelf && u.isVerified && (
                              <span className="admin-users-self-note">Current admin</span>
                            )}
                          </div>
                        </td>
                      </tr>

                      {confirmingThis && (
                        <tr className="admin-users-confirm-row">
                          <td colSpan={7}>
                            <div
                              className="admin-users-confirm-bar"
                              role="region"
                              aria-label="Confirm action"
                            >
                              <div className="admin-users-confirm-content">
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
                                    className="admin-users-confirm-input"
                                  />
                                )}
                              </div>
                              <div className="admin-users-confirm-buttons">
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
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="admin-users-pagination">
              <button
                type="button"
                className="secondary-button"
                disabled={currentPage <= 1}
                onClick={() => handlePageChange(currentPage - 1)}
              >
                Previous
              </button>
              <span>
                Page {currentPage} of {totalPages}
              </span>
              <button
                type="button"
                className="secondary-button"
                disabled={currentPage >= totalPages}
                onClick={() => handlePageChange(currentPage + 1)}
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
