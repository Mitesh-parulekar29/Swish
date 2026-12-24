import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../../features/auth/authContext";
import {
  getAdminReports,
  reviewAdminReport,
  suspendAdminUser,
} from "../../features/admin/adminApi";
import { resolveMediaUrl } from "../../utils/mediaUrl";
import AdminShell from "../../components/AdminShell";

const PAGE_LIMIT = 15;

export default function AdminReports() {
  const { token, user: me, logout } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const statusFilter = searchParams.get("status") ?? "pending";
  const reasonFilter = searchParams.get("reason") || "";
  const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10) || 1);

  const [reports, setReports] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_LIMIT, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busyId, setBusyId] = useState("");
  const [pendingAction, setPendingAction] = useState(null);
  const [moderationNotes, setModerationNotes] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;

    getAdminReports(token, {
      status: statusFilter === "all" ? "" : statusFilter,
      reason: reasonFilter,
      page,
      limit: PAGE_LIMIT,
    })
      .then((res) => {
        if (!active) return;
        setReports(res.data.reports);
        setPagination(res.data.pagination);
        setError("");
      })
      .catch((err) => {
        if (!active) return;
        if (err?.status === 401) {
          logout();
          return;
        }
        setError(err?.message || "Failed to load content reports.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, statusFilter, reasonFilter, page, logout, reloadKey]);

  function updateFilters(next) {
    const updated = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(next)) {
      if (v !== "") updated.set(k, String(v));
      else updated.delete(k);
    }
    setPendingAction(null);
    setModerationNotes("");
    setLoading(true);
    setSearchParams(updated);
  }

  async function executeReview(report, action) {
    if (busyId) return;
    setBusyId(report.id);
    setError("");
    setFeedback("");

    try {
      const res = await reviewAdminReport(token, report.id, {
        action,
        notes: moderationNotes.trim(),
      });
      setFeedback(res.message || "Moderation action applied.");
      setPendingAction(null);
      setModerationNotes("");
      setReloadKey((k) => k + 1);
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setError(err?.message || "Failed to complete moderation action.");
    } finally {
      setBusyId("");
    }
  }

  async function executeSuspendAuthor(report) {
    if (busyId || !report.postAuthor?.id) return;
    setBusyId(report.id);
    setError("");
    setFeedback("");

    try {
      const res = await suspendAdminUser(token, report.postAuthor.id, {
        suspended: true,
        reason: moderationNotes.trim() || `Policy violation (${report.reason})`,
      });
      setFeedback(res.message || "Author account suspended.");
      setPendingAction(null);
      setModerationNotes("");
      setReloadKey((k) => k + 1);
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setError(err?.message || "Failed to suspend author account.");
    } finally {
      setBusyId("");
    }
  }

  const totalPages = Math.max(1, Math.ceil((pagination.total || 0) / PAGE_LIMIT));

  return (
    <AdminShell
      title="Content Moderation"
      subtitle="Inspect reported campus posts, dismiss invalid reports, remove violating content, and review moderation history."
    >
      <div className="admin-toolbar">
        <div className="admin-filters">
          <label>
            Status
            <select
              value={statusFilter}
              onChange={(e) => updateFilters({ status: e.target.value, page: "1" })}
            >
              <option value="pending">Pending</option>
              <option value="resolved">Resolved</option>
              <option value="dismissed">Dismissed</option>
              <option value="all">All reports</option>
            </select>
          </label>

          <label>
            Reason
            <select
              value={reasonFilter}
              onChange={(e) => updateFilters({ reason: e.target.value, page: "1" })}
            >
              <option value="">All reasons</option>
              <option value="spam">Spam</option>
              <option value="harassment">Harassment</option>
              <option value="inappropriate_content">Inappropriate content</option>
              <option value="misinformation">Misinformation</option>
              <option value="hate_speech">Hate speech</option>
              <option value="other">Other</option>
            </select>
          </label>
        </div>

        <span className="admin-count-note">
          {pagination.total} {pagination.total === 1 ? "report" : "reports"}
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
        <div className="page-loading">Loading reports…</div>
      ) : reports.length === 0 ? (
        <div className="admin-card">
          <p className="admin-empty-text">No reports match the selected filters.</p>
        </div>
      ) : (
        <div className="admin-card">
          <div className="admin-list">
            {reports.map((report) => {
              const isBusy = busyId === report.id;
              const confirmingThis = pendingAction?.reportId === report.id;
              const canSuspendAuthor =
                report.postAuthor?.id &&
                report.postAuthor.id !== me?.id &&
                !report.postAuthor.isSuspended;

              return (
                <div className="admin-report-item" key={report.id}>
                  <div className="admin-report-header">
                    <div className="admin-badges">
                      <span
                        className={`status-pill ${
                          report.status === "pending"
                            ? "status-pending"
                            : report.status === "resolved"
                              ? "status-verified"
                              : "status-rejected"
                        }`}
                      >
                        {report.status}
                      </span>
                      <span className="profile-role-badge">
                        {report.reason.replace(/_/g, " ")}
                      </span>
                      {report.status === "pending" && report.pendingReportsForPost > 1 && (
                        <span className="status-pill status-rejected">
                          {report.pendingReportsForPost} active reports on post
                        </span>
                      )}
                    </div>
                    <span className="admin-meta-text">
                      Reported {new Date(report.createdAt).toLocaleString()}
                    </span>
                  </div>

                  <div className="admin-report-body">
                    {report.post.image && (
                      <img
                        className="admin-report-thumb"
                        src={resolveMediaUrl(report.post.image)}
                        alt={
                          report.post.caption
                            ? `Reported post: ${report.post.caption.slice(0, 60)}`
                            : "Reported content"
                        }
                        loading="lazy"
                        decoding="async"
                      />
                    )}
                    <div className="admin-report-details">
                      <p className="admin-report-caption">
                        <strong>Post by @{report.postAuthor.username}</strong>
                        {report.postAuthor.isSuspended && " (Suspended)"}
                        {!report.postExists && " (Post removed)"}
                        {report.post.caption ? `: "${report.post.caption}"` : " (No caption)"}
                      </p>
                      {report.postExists && (
                        <Link to={`/post/${report.postId}`} className="comments-link">
                          Inspect live post
                        </Link>
                      )}
                      {report.description && (
                        <p className="admin-meta-text">Reporter details: {report.description}</p>
                      )}
                      {report.reporter && (
                        <p className="admin-meta-text">
                          Reported by @{report.reporter.username} ({report.reporter.email})
                        </p>
                      )}
                      {report.status !== "pending" && (
                        <p className="admin-meta-text">
                          Moderation: {report.moderationAction.replace(/_/g, " ")}
                          {report.reviewedBy ? ` by @${report.reviewedBy.username}` : ""}
                          {report.reviewedAt ? ` on ${new Date(report.reviewedAt).toLocaleString()}` : ""}
                          {report.moderationNotes ? ` — "${report.moderationNotes}"` : ""}
                        </p>
                      )}
                    </div>
                  </div>

                  {report.status === "pending" && (
                    <div className="admin-user-actions">
                      <button
                        type="button"
                        className="primary-button"
                        disabled={isBusy}
                        onClick={() => {
                          setModerationNotes("");
                          setPendingAction({ reportId: report.id, type: "remove_post" });
                        }}
                      >
                        Remove post
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={isBusy}
                        onClick={() => {
                          setModerationNotes("");
                          setPendingAction({ reportId: report.id, type: "dismiss" });
                        }}
                      >
                        Dismiss report
                      </button>
                      {canSuspendAuthor && (
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={isBusy}
                          onClick={() => {
                            setModerationNotes("");
                            setPendingAction({ reportId: report.id, type: "suspend_author" });
                          }}
                        >
                          Suspend author
                        </button>
                      )}
                    </div>
                  )}

                  {confirmingThis && (
                    <div className="admin-confirm-bar" role="region" aria-label="Confirm moderation action">
                      <div className="admin-confirm-content">
                        <span>
                          {pendingAction.type === "remove_post"
                            ? "Confirm permanently deleting this post and resolving all active reports on it?"
                            : pendingAction.type === "suspend_author"
                              ? `Confirm suspending @${report.postAuthor.username}?`
                              : "Confirm dismissing this report? Other active reports on this post will remain open."}
                        </span>
                        <input
                          type="text"
                          value={moderationNotes}
                          onChange={(e) => setModerationNotes(e.target.value)}
                          placeholder="Optional moderation note"
                          maxLength={500}
                          className="admin-inline-input"
                        />
                      </div>
                      <div className="button-row">
                        <button
                          type="button"
                          className="primary-button"
                          disabled={isBusy}
                          onClick={() =>
                            pendingAction.type === "suspend_author"
                              ? executeSuspendAuthor(report)
                              : executeReview(report, pendingAction.type)
                          }
                        >
                          {isBusy ? "Applying…" : "Confirm"}
                        </button>
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={isBusy}
                          onClick={() => {
                            setPendingAction(null);
                            setModerationNotes("");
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
