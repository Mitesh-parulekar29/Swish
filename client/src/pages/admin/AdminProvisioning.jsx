import { useEffect, useState } from "react";
import { useAuth } from "../../features/auth/authContext";
import { getAdminUsers, provisionAdminAccount } from "../../features/admin/adminApi";
import AdminShell from "../../components/AdminShell";
import Avatar from "../../components/Avatar";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const INITIAL_FORM = {
  name: "",
  email: "",
  password: "",
  department: "",
};

export default function AdminProvisioning() {
  const { token, logout } = useAuth();
  const [admins, setAdmins] = useState([]);
  const [loadingAdmins, setLoadingAdmins] = useState(true);
  const [form, setForm] = useState(INITIAL_FORM);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;

    getAdminUsers(token, { role: "admin", limit: 50 })
      .then((res) => {
        if (!active) return;
        setAdmins(res.data.users);
      })
      .catch((err) => {
        if (!active) return;
        if (err?.status === 401) {
          logout();
          return;
        }
        setError(err?.message || "Failed to load administrator accounts.");
      })
      .finally(() => {
        if (active) setLoadingAdmins(false);
      });

    return () => {
      active = false;
    };
  }, [token, logout, reloadKey]);

  function updateField(e) {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (confirming) setConfirming(false);
  }

  function validateForm() {
    const trimmedName = form.name.trim();
    const trimmedEmail = form.email.trim().toLowerCase();
    if (trimmedName.length < 2 || trimmedName.length > 80) {
      return "Full name must be between 2 and 80 characters.";
    }
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      return "Please enter a valid email address.";
    }
    if (form.password.length < 8 || form.password.length > 128) {
      return "Password must be between 8 and 128 characters.";
    }
    if (!/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) {
      return "Password must include at least one letter and one number.";
    }
    if (form.department.trim().length > 80) {
      return "Department must be 80 characters or fewer.";
    }
    return null;
  }

  function handleRequestProvision(e) {
    e.preventDefault();
    if (submitting) return;
    const validationError = validateForm();
    if (validationError) {
      setError(validationError);
      setFeedback("");
      return;
    }
    setError("");
    setFeedback("");
    setConfirming(true);
  }

  async function handleConfirmProvision() {
    if (submitting) return;
    setSubmitting(true);
    setError("");
    setFeedback("");

    try {
      const res = await provisionAdminAccount(token, {
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        department: form.department.trim(),
      });
      setAdmins((prev) => [res.data.user, ...prev]);
      setForm(INITIAL_FORM);
      setConfirming(false);
      setFeedback(res.message || "Administrator account provisioned successfully.");
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setError(err?.message || "Failed to provision administrator account.");
      setConfirming(false);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AdminShell
      title="Admin Provisioning"
      subtitle="Create verified administrator accounts securely. Public registration cannot grant admin privileges."
    >
      <div className="admin-card">
        <h2>Provision New Administrator</h2>
        <form className="admin-form" onSubmit={handleRequestProvision} noValidate>
          <div className="admin-form-grid">
            <label>
              Full name *
              <input
                name="name"
                value={form.name}
                onChange={updateField}
                maxLength={80}
                placeholder="Administrator name"
                required
              />
            </label>

            <label>
              Email *
              <input
                name="email"
                type="email"
                value={form.email}
                onChange={updateField}
                placeholder="admin@campus.edu"
                required
              />
            </label>

            <label>
              Initial password *
              <input
                name="password"
                type="password"
                value={form.password}
                onChange={updateField}
                placeholder="8+ chars, letters & numbers"
                autoComplete="new-password"
                required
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

          {confirming ? (
            <div className="admin-confirm-bar" role="region" aria-label="Confirm admin provisioning">
              <span>
                Confirm provisioning a verified Administrator account for{" "}
                <strong>{form.email.trim().toLowerCase()}</strong>?
              </span>
              <div className="button-row">
                <button
                  type="button"
                  className="primary-button"
                  disabled={submitting}
                  onClick={handleConfirmProvision}
                >
                  {submitting ? "Provisioning…" : "Confirm provision"}
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={submitting}
                  onClick={() => setConfirming(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="button-row">
              <button type="submit" className="primary-button" disabled={submitting}>
                Provision administrator
              </button>
            </div>
          )}
        </form>
      </div>

      <div className="admin-card">
        <div className="admin-card-head">
          <div>
            <h2>Current Administrators</h2>
            <p>{admins.length} administrator {admins.length === 1 ? "account" : "accounts"}</p>
          </div>
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              setLoadingAdmins(true);
              setReloadKey((k) => k + 1);
            }}
          >
            Refresh
          </button>
        </div>

        {loadingAdmins ? (
          <div className="page-loading">Loading administrators…</div>
        ) : admins.length === 0 ? (
          <p className="admin-empty-text">No administrator accounts found.</p>
        ) : (
          <div className="admin-list">
            {admins.map((admin) => (
              <div className="admin-list-row" key={admin.id}>
                <div className="user-inline">
                  <Avatar user={admin} size={40} />
                  <div>
                    <strong>{admin.name} (@{admin.username})</strong>
                    <span>
                      {admin.email}
                      {admin.department ? ` · ${admin.department}` : ""}
                    </span>
                  </div>
                </div>
                <span className={`status-pill ${admin.isVerified ? "status-verified" : "status-pending"}`}>
                  {admin.isVerified ? "verified" : "pending"}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </AdminShell>
  );
}
