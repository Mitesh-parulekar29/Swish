import { useEffect, useState } from "react";
import { useAuth } from "../features/auth/authContext";
import { changePassword, deactivateAccount, deleteAccount } from "../features/auth/authApi";
import { useToast } from "../features/toast/ToastContext";
import "../components/Overlays.css";
import { listBlockedUsers, unblockUser, updatePrivacy } from "../features/auth/relationshipApi";
import Avatar from "../components/Avatar";
import ProfileEditForm from "../components/ProfileEditForm";
import { getStoredTheme, setTheme } from "../utils/theme";

function PrivacySection() {
  const { token, user, setUser, logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const isPrivate = Boolean(user?.isPrivate);

  const toggle = async () => {
    if (busy) return;
    const next = !isPrivate;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const res = await updatePrivacy(token, next);
      setUser((prev) => ({ ...prev, ...res.data.user }));
      setSuccess(next ? "Your account is now private." : "Your account is now public.");
    } catch (err) {
      if (err?.status === 401) return logout();
      setError(err.message || "Unable to update privacy.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings-card settings-section">
      <div className="settings-row">
        <div>
          <strong>Account visibility</strong>
          <p className="settings-help">
            {isPrivate
              ? "Only approved followers can see your posts. New followers must send a request."
              : "Anyone on campus can follow you and see your posts."}
          </p>
        </div>
        <div className="privacy-switch-row">
          <div className="privacy-switch-labels" aria-hidden="true">
            <span className={isPrivate ? "" : "current"}>Public</span>
            <span>/</span>
            <span className={isPrivate ? "current" : ""}>Private</span>
          </div>
          <button
            type="button"
            role="switch"
            className="toggle-switch"
            aria-checked={isPrivate}
            aria-label={`Private account, currently ${isPrivate ? "private" : "public"}`}
            onClick={toggle}
            disabled={busy}
          >
            <span className="toggle-switch-knob" />
          </button>
        </div>
      </div>
      {error && <p className="form-error">{error}</p>}
      {success && <p className="form-success">{success}</p>}
    </div>
  );
}

function ChangePasswordSection() {
  const { token, user, login } = useAuth();
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const update = (e) => setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    setSuccess("");

    if (form.next.length < 8 || !/[A-Za-z]/.test(form.next) || !/\d/.test(form.next)) {
      setError("New password must be 8+ characters with at least one letter and one number.");
      return;
    }
    if (form.next !== form.confirm) {
      setError("New passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const res = await changePassword(token, form.current, form.next);
      // The server revokes older sessions and returns a fresh token so this device stays signed in.
      login(res.data.token, user);
      setForm({ current: "", next: "", confirm: "" });
      setSuccess("Password updated. Other devices have been signed out.");
    } catch (err) {
      setError(err.message || "Unable to update password.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h2 className="settings-subheading">Change password</h2>
      <div className="settings-card settings-section">
        <form className="profile-edit-form" onSubmit={submit} noValidate>
          <label>
            Current password
            <input name="current" type="password" value={form.current} onChange={update} autoComplete="current-password" maxLength={128} required />
          </label>
          <label>
            New password
            <input name="next" type="password" value={form.next} onChange={update} autoComplete="new-password" maxLength={128} required />
          </label>
          <label>
            Confirm new password
            <input name="confirm" type="password" value={form.confirm} onChange={update} autoComplete="new-password" maxLength={128} required />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          {success && <p className="form-success">{success}</p>}
          <div className="button-row">
            <button type="submit" className="primary-button" disabled={busy || !form.current || !form.next}>
              {busy ? "Updating…" : "Update password"}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}

function DangerZoneSection() {
  const { token, logout } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState(null); // null | "deactivate" | "delete"
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const open = (nextMode) => {
    setMode(nextMode);
    setPassword("");
    setConfirmation("");
    setError("");
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy || !mode) return;
    setBusy(true);
    setError("");
    try {
      if (mode === "deactivate") {
        await deactivateAccount(token, password);
        toast.success("Account deactivated. Sign in any time to reactivate it.");
      } else {
        await deleteAccount(token, password, confirmation);
        toast.success("Your account has been permanently deleted.");
      }
      // The server already ended every session; this clears local state and returns to sign in.
      logout();
    } catch (err) {
      setError(err.message || "Something went wrong. Please try again.");
      setBusy(false);
    }
  };

  const isDelete = mode === "delete";

  return (
    <>
      <h2 className="settings-subheading">Danger zone</h2>
      <div className="settings-card settings-section" style={{ borderColor: "#c92a37" }}>
        {!mode && (
          <>
            <div>
              <strong>Deactivate account</strong>
              <p className="char-count" style={{ margin: "4px 0 10px" }}>
                Hides your profile, posts and comments until you sign in again. Nothing is deleted.
              </p>
              <button type="button" className="secondary-button" onClick={() => open("deactivate")}>
                Deactivate account
              </button>
            </div>
            <div className="settings-row" style={{ flexDirection: "column", gap: 4 }}>
              <strong>Delete account permanently</strong>
              <p className="char-count" style={{ margin: "0 0 10px" }}>
                Permanently removes your profile, posts, comments, likes, followers, messages and
                photos. This cannot be undone.
              </p>
              <div>
                <button type="button" className="danger-button" onClick={() => open("delete")}>
                  Delete account
                </button>
              </div>
            </div>
          </>
        )}

        {mode && (
          <form className="profile-edit-form" onSubmit={submit} noValidate>
            <strong>{isDelete ? "Delete your account permanently" : "Deactivate your account"}</strong>
            <p className="char-count" style={{ margin: 0 }}>
              {isDelete
                ? "This removes everything and cannot be undone. Enter your password and type DELETE to confirm."
                : "You will be signed out on every device. Sign in again whenever you want to come back."}
            </p>
            <label>
              Password
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                maxLength={128}
                required
              />
            </label>
            {isDelete && (
              <label>
                Type DELETE to confirm
                <input
                  value={confirmation}
                  onChange={(e) => setConfirmation(e.target.value)}
                  autoComplete="off"
                  maxLength={10}
                  required
                />
              </label>
            )}
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="button-row">
              <button
                type="submit"
                className={isDelete ? "danger-button" : "primary-button"}
                disabled={busy || !password || (isDelete && confirmation !== "DELETE")}
              >
                {busy ? "Please wait…" : isDelete ? "Delete forever" : "Deactivate"}
              </button>
              <button type="button" className="secondary-button" disabled={busy} onClick={() => setMode(null)}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}

function BlockedAccountsSection() {
  const { token, logout } = useAuth();
  const [blocked, setBlocked] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  useEffect(() => {
    let active = true;
    listBlockedUsers(token)
      .then((res) => {
        if (!active) return;
        setBlocked(res.data.users);
        setError("");
      })
      .catch((err) => {
        if (!active) return;
        if (err?.status === 401) return logout();
        setError(err.message || "Failed to load blocked accounts.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, logout]);

  const unblock = async (id) => {
    if (busyId) return;
    setBusyId(id);
    setError("");
    try {
      await unblockUser(token, id);
      setBlocked((prev) => prev.filter((u) => u.id !== id));
    } catch (err) {
      if (err?.status === 401) return logout();
      setError(err.message || "Unable to unblock this account.");
    } finally {
      setBusyId("");
    }
  };

  return (
    <>
      <h2 className="settings-subheading" id="blocked-accounts">Blocked accounts</h2>
      <div className="settings-card settings-section">
        {loading ? (
          <p className="settings-help" role="status">Loading blocked accounts…</p>
        ) : blocked.length === 0 ? (
          <p className="settings-help">You haven&apos;t blocked anyone.</p>
        ) : (
          <ul className="settings-list">
            {blocked.map((u) => (
              <li key={u.id} className="settings-list-item">
                <div className="user-inline">
                  <Avatar user={u} size={40} />
                  <div>
                    <strong>{u.username}</strong>
                    <span>{u.name}</span>
                  </div>
                </div>
                <button type="button" className="secondary-button" disabled={busyId === u.id} onClick={() => unblock(u.id)}>
                  {busyId === u.id ? "Unblocking…" : "Unblock"}
                </button>
              </li>
            ))}
          </ul>
        )}
        {error && <p className="form-error">{error}</p>}
      </div>
    </>
  );
}

function AppearanceSection() {
  const [theme, setThemeState] = useState(() => getStoredTheme());

  const choose = (next) => {
    setThemeState(setTheme(next));
  };

  return (
    <>
      <h2 className="settings-subheading">Appearance</h2>
      <div className="settings-card settings-section">
        <div className="settings-row">
          <div>
            <strong>Theme</strong>
            <p className="settings-help">Saved on this device and applied every time you open Swish.</p>
          </div>
          <div className="segmented" role="group" aria-label="Theme">
            <button type="button" aria-pressed={theme === "light"} onClick={() => choose("light")}>
              Light
            </button>
            <button type="button" aria-pressed={theme === "dark"} onClick={() => choose("dark")}>
              Dark
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

export default function Settings() {
  const { user } = useAuth();

  return (
    <section className="page narrow-page">
      <h1>Settings</h1>

      <div className="settings-card">
        <div className="user-inline">
          <Avatar user={user} size={64} />
          <div>
            <strong>{user?.username}</strong>
            <span>{user?.name}</span>
          </div>
        </div>
        <div className="settings-row">
          <span>Account privacy</span>
          <span>{user?.isPrivate ? "Private" : "Public"}</span>
        </div>
        <div className="settings-row">
          <span>Email</span>
          <span>{user?.email}</span>
        </div>
        <div className="settings-row">
          <span>Campus role</span>
          <span style={{ textTransform: "capitalize" }}>{user?.role}</span>
        </div>
      </div>

      <AppearanceSection />

      <h2 className="settings-subheading">Privacy</h2>
      <PrivacySection />


      <ChangePasswordSection />

      <BlockedAccountsSection />

      <h2 className="settings-subheading">Edit profile</h2>
      <ProfileEditForm key={user?.id || "settings"} user={user} />

      <DangerZoneSection />
    </section>
  );
}
