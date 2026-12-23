import { useEffect, useState } from "react";
import { useAuth } from "../../features/auth/authContext";
import {
  addCampusMember,
  getCampusMembers,
  removeCampusMember,
} from "../../features/admin/adminApi";
import AdminShell from "../../components/AdminShell";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const INITIAL_FORM = {
  email: "",
  name: "",
  role: "student",
  campusId: "",
  department: "",
};

export default function AdminCampusMembers() {
  const { token, logout } = useAuth();
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [form, setForm] = useState(INITIAL_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState("");
  const [removingId, setRemovingId] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;

    getCampusMembers(token)
      .then((res) => {
        if (!active) return;
        setMembers(res.data.members);
        setError("");
      })
      .catch((err) => {
        if (!active) return;
        if (err?.status === 401) {
          logout();
          return;
        }
        setError(err?.message || "Failed to load campus roster.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, logout, reloadKey]);

  function updateField(e) {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  }

  async function handleAddMember(e) {
    e.preventDefault();
    if (submitting) return;

    const email = form.email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(email)) {
      setError("Please enter a valid campus email address.");
      setFeedback("");
      return;
    }

    setError("");
    setFeedback("");
    setSubmitting(true);

    try {
      const res = await addCampusMember(token, {
        email,
        name: form.name.trim(),
        role: form.role,
        campusId: form.campusId.trim(),
        department: form.department.trim(),
      });
      const added = res.data.member;
      setMembers((prev) => {
        const filtered = prev.filter((item) => item.id !== added.id);
        return [added, ...filtered];
      });
      setForm(INITIAL_FORM);
      setFeedback(res.message || "Campus member added to roster.");
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setError(err?.message || "Failed to add campus member.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmRemove(memberId) {
    if (removingId) return;
    setRemovingId(memberId);
    setError("");
    setFeedback("");

    try {
      const res = await removeCampusMember(token, memberId);
      setMembers((prev) => prev.filter((m) => m.id !== memberId));
      setConfirmRemoveId("");
      setFeedback(res.message || "Campus member deactivated.");
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setError(err?.message || "Failed to deactivate campus member.");
    } finally {
      setRemovingId("");
    }
  }

  return (
    <AdminShell
      title="Campus Roster"
      subtitle="Pre-approve institutional student and faculty emails eligible for campus registration."
    >
      <div className="admin-card">
        <h2>Add Campus Member</h2>
        <form className="admin-form" onSubmit={handleAddMember} noValidate>
          <div className="admin-form-grid">
            <label>
              Campus email *
              <input
                name="email"
                type="email"
                value={form.email}
                onChange={updateField}
                placeholder="member@campus.edu"
                required
              />
            </label>

            <label>
              Role
              <select name="role" value={form.role} onChange={updateField}>
                <option value="student">Student</option>
                <option value="faculty">Faculty</option>
              </select>
            </label>

            <label>
              Full name
              <input
                name="name"
                value={form.name}
                onChange={updateField}
                maxLength={80}
                placeholder="Optional name"
              />
            </label>

            <label>
              Campus ID
              <input
                name="campusId"
                value={form.campusId}
                onChange={updateField}
                maxLength={64}
                placeholder="Optional ID"
              />
            </label>

            <label>
              Department
              <input
                name="department"
                value={form.department}
                onChange={updateField}
                maxLength={80}
                placeholder="Optional department"
              />
            </label>
          </div>

          {error && <p className="form-error" role="alert">{error}</p>}
          {feedback && <p className="form-success">{feedback}</p>}

          <div className="button-row">
            <button type="submit" className="primary-button" disabled={submitting}>
              {submitting ? "Adding…" : "Add to roster"}
            </button>
          </div>
        </form>
      </div>

      <div className="admin-card">
        <div className="admin-card-head">
          <div>
            <h2>Active Roster Entries</h2>
            <p>{members.length} active {members.length === 1 ? "member" : "members"}</p>
          </div>
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              setLoading(true);
              setReloadKey((k) => k + 1);
            }}
          >
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="page-loading">Loading campus roster…</div>
        ) : members.length === 0 ? (
          <p className="admin-empty-text">No active campus roster records found.</p>
        ) : (
          <div className="admin-list">
            {members.map((m) => (
              <div className="admin-user-item" key={m.id}>
                <div className="admin-user-main">
                  <div>
                    <strong>{m.email}</strong>
                    <p className="admin-meta-text">
                      {[m.name, m.campusId ? `ID: ${m.campusId}` : "", m.department].filter(Boolean).join(" · ") || "No additional details"}
                    </p>
                  </div>
                  <div className="admin-badges">
                    <span className="profile-role-badge">{m.role}</span>
                    <span className={`status-pill ${m.claimedBy ? "status-verified" : "status-pending"}`}>
                      {m.claimedBy ? "claimed" : "unclaimed"}
                    </span>
                  </div>
                </div>

                <div className="admin-user-actions">
                  {confirmRemoveId === m.id ? (
                    <div className="button-row">
                      <button
                        type="button"
                        className="primary-button"
                        disabled={removingId === m.id}
                        onClick={() => handleConfirmRemove(m.id)}
                      >
                        {removingId === m.id ? "Removing…" : "Confirm remove"}
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={removingId === m.id}
                        onClick={() => setConfirmRemoveId("")}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => setConfirmRemoveId(m.id)}
                    >
                      Deactivate
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AdminShell>
  );
}
