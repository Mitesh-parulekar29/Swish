import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../features/auth/authContext";
import { getUser, followUser, unfollowUser } from "../features/auth/usersApi";
import { getUserPosts } from "../features/posts/postsApi";
import { resolveMediaUrl } from "../utils/mediaUrl";
import Avatar from "../components/Avatar";
import ProfileEditForm from "../components/ProfileEditForm";

function formatRoleLabel(role) {
  if (!role) return "";
  if (role === "admin") return "Administrator";
  return role.charAt(0).toUpperCase() + role.slice(1);
}

export default function Profile() {
  const { username } = useParams();
  const { token, user: me, setUser, logout } = useAuth();
  const target = username || me?.username;

  const [profile, setProfile] = useState(null);
  const [posts, setPosts] = useState([]);
  const [postsHidden, setPostsHidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState("");
  const [actionError, setActionError] = useState("");
  const [editing, setEditing] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [followBusy, setFollowBusy] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const followBusyRef = useRef(false);

  useEffect(() => {
    if (!token || !target) return undefined;
    let active = true;

    Promise.all([getUser(token, target), getUserPosts(token, target)])
      .then(([u, p]) => {
        if (!active) return;
        setProfile(u.data.user);
        setPosts(p.data.posts);
        setFetchError("");
      })
      .catch((err) => {
        if (!active) return;
        if (err?.status === 401) {
          logout();
          return;
        }
        setProfile(null);
        setPosts([]);
        setFetchError(err?.status !== 404 ? err?.message || "Failed to load profile." : "");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, target, reloadCount, logout]);

  if (loading) return <div className="page-loading">Loading profile…</div>;

  if (fetchError) {
    return (
      <div className="page-empty">
        <h2>Unable to load profile</h2>
        <p>{fetchError}</p>
        <button
          type="button"
          className="primary-button"
          onClick={() => {
            setLoading(true);
            setFetchError("");
            setReloadCount((c) => c + 1);
          }}
        >
          Retry
        </button>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="page-empty">
        <h2>User not found</h2>
        <Link to="/search">Back to search</Link>
      </div>
    );
  }

  const toggleFollow = async () => {
    if (followBusyRef.current) return;
    followBusyRef.current = true;
    setFollowBusy(true);
    setActionError("");
    try {
      const result = profile.isFollowing
        ? await unfollowUser(token, profile.id)
        : await followUser(token, profile.id);
      setProfile((p) => ({
        ...p,
        isFollowing: Boolean(result.data.isFollowing),
        followersCount:
          result.data.user?.followersCount ??
          p.followersCount + (result.data.isFollowing ? 1 : -1),
      }));
      if (typeof result.data.currentUserFollowingCount === "number") {
        setUser((prev) =>
          prev ? { ...prev, followingCount: result.data.currentUserFollowingCount } : prev
        );
      }
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setActionError(err.message || "Unable to update follow status.");
    } finally {
      followBusyRef.current = false;
      setFollowBusy(false);
    }
  };

  const handleProfileUpdated = (updatedUser, message, closeForm = false) => {
    setProfile((prev) => ({
      ...prev,
      ...updatedUser,
      isMe: true,
    }));
    if (message) {
      setStatusMessage(message);
    }
    if (closeForm) {
      setEditing(false);
    }
  };

  const academicDetails = [profile.department, profile.course, profile.batch].filter(Boolean);

  return (
    <section className="profile-page-new">
      <header className="profile-top">
        <Avatar user={profile} size={150} />
        <div className="profile-main-info">
          <div className="profile-title">
            <h1>{profile.username}</h1>
            {profile.role && <span className="profile-role-badge">{formatRoleLabel(profile.role)}</span>}
            {profile.isMe ? (
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  setEditing((prev) => !prev);
                  setStatusMessage("");
                }}
              >
                {editing ? "Close editor" : "Edit profile"}
              </button>
            ) : (
              <button
                type="button"
                className="primary-button"
                disabled={followBusy}
                onClick={toggleFollow}
              >
                {profile.isFollowing ? "Following" : "Follow"}
              </button>
            )}
          </div>

          <p className="profile-name">{profile.name}</p>
          {profile.bio && <p className="profile-bio-new">{profile.bio}</p>}

          {academicDetails.length > 0 && (
            <div className="profile-meta-chips">
              {profile.department && <span>{profile.department}</span>}
              {profile.course && <span>{profile.course}</span>}
              {profile.batch && <span>Batch {profile.batch}</span>}
            </div>
          )}

          <div className="profile-counts">
            <span>
              <b>{profile.postsCount}</b> posts
            </span>
            <span>
              <b>{profile.followersCount}</b> followers
            </span>
            <span>
              <b>{profile.followingCount}</b> following
            </span>
          </div>

          {actionError && <p className="form-error">{actionError}</p>}
          {!editing && statusMessage && <p className="form-success">{statusMessage}</p>}
        </div>
      </header>

      {profile.isMe && editing && (
        <div className="profile-edit-section">
          <ProfileEditForm
            key={profile.id}
            user={profile}
            onUpdated={handleProfileUpdated}
            onCancel={() => setEditing(false)}
          />
        </div>
      )}

      <div className="profile-tabs">
        <span>Posts</span>
      </div>

      {posts.length ? (
        <div className="post-grid">
          {posts.map((post) => (
            <article className="grid-post" key={post.id}>
              <Link
                to={`/post/${post.id}`}
                aria-label={post.caption ? post.caption.slice(0, 80) : `View post by @${profile.username}`}
              >
                {post.image ? (
                  <img
                    src={resolveMediaUrl(post.image)}
                    alt={post.caption || `Post by @${profile.username}`}
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <div className="grid-text">{post.caption}</div>
                )}
              </Link>
            </article>
          ))}
        </div>
      ) : (
        <div className="profile-empty">
          <div className="empty-circle">+</div>
          <h2>No posts yet</h2>
          {profile.isMe && (
            <p>
              Share your first post from <Link to="/create">Create</Link>.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
