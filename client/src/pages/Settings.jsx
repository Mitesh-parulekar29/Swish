import { useEffect, useState } from "react";
import { useAuth } from "../features/auth/authContext";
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


      <BlockedAccountsSection />

      <h2 className="settings-subheading">Edit profile</h2>
      <ProfileEditForm key={user?.id || "settings"} user={user} />
    </section>
  );
}
