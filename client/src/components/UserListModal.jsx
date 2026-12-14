import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../features/auth/authContext";
import { followUser, unfollowUser } from "../features/auth/usersApi";
import { Modal } from "./Overlays";
import Avatar from "./Avatar";

/**
 * Floating list of people (post likes, followers, following). Rows show avatar, name and
 * username, link to the profile, and carry a Follow/Requested/Following action where relevant.
 */
export default function UserListModal({ title, loadUsers, emptyText, onClose }) {
  const { token, logout } = useAuth();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    // The modal mounts fresh each time it opens, so the initial loading state is already correct.
    let active = true;
    loadUsers()
      .then((res) => {
        if (active) setUsers(res.data.users || []);
      })
      .catch((err) => {
        if (!active) return;
        if (err?.status === 401) return logout();
        setError(err?.message || "Failed to load this list.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // loadUsers is an inline closure in callers; it only needs to run once per open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const toggleFollow = async (row) => {
    if (busyId) return;
    const cancelling = row.isFollowing || row.followRequestStatus === "pending";
    setBusyId(row.id);
    setActionError("");
    try {
      const res = cancelling ? await unfollowUser(token, row.id) : await followUser(token, row.id);
      const isFollowing = Boolean(res.data.isFollowing);
      const followRequestStatus = res.data.followRequestStatus || (isFollowing ? "accepted" : "none");
      setUsers((prev) =>
        prev.map((u) => (u.id === row.id ? { ...u, isFollowing, followRequestStatus } : u))
      );
    } catch (err) {
      if (err?.status === 401) return logout();
      setActionError(err?.message || "Unable to update follow status.");
    } finally {
      setBusyId("");
    }
  };

  const actionLabel = (row) => {
    if (row.isFollowing) return "Following";
    if (row.followRequestStatus === "pending") return "Requested";
    return "Follow";
  };

  return (
    <Modal title={title} onClose={onClose} size="md">
      {loading && <p className="overlay-status" role="status">Loading…</p>}
      {!loading && error && (
        <div className="overlay-body">
          <p className="form-error" role="alert">{error}</p>
        </div>
      )}
      {!loading && !error && users.length === 0 && <p className="overlay-status">{emptyText}</p>}
      {!loading && !error && users.length > 0 && (
        <>
          {actionError && (
            <p className="form-error overlay-body" style={{ paddingBottom: 0 }} role="alert">
              {actionError}
            </p>
          )}
          <ul className="overlay-list">
            {users.map((row) => (
              <li key={row.id}>
                <Link to={`/profile/${row.username}`} className="overlay-user" onClick={onClose}>
                  <Avatar user={row} size={42} />
                  <div>
                    <strong>{row.username}</strong>
                    <span>{row.name}</span>
                  </div>
                </Link>
                {!row.isMe && (
                  <button
                    type="button"
                    className={`follow-action ${row.isFollowing || row.followRequestStatus === "pending" ? "secondary-button" : "primary-button"}`}
                    disabled={busyId === row.id}
                    onClick={() => toggleFollow(row)}
                    aria-label={`${actionLabel(row)} @${row.username}`}
                  >
                    {busyId === row.id ? "…" : actionLabel(row)}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}
