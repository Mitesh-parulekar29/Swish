import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../features/auth/authContext";
import { getUser, followUser, unfollowUser, getFollowers, getFollowing } from "../features/auth/usersApi";
import { blockUser, unblockUser } from "../features/auth/relationshipApi";
import { openConversation } from "../features/messages/messagesApi";
import { getUserPosts } from "../features/posts/postsApi";
import Avatar from "../components/Avatar";
import ProfileEditForm from "../components/ProfileEditForm";
import UserListModal from "../components/UserListModal";
import PostCard from "../components/PostCard";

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
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState("");
  const [actionError, setActionError] = useState("");
  const [editing, setEditing] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [followBusy, setFollowBusy] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [messageBusy, setMessageBusy] = useState(false);
  const [listKind, setListKind] = useState(null);
  const followBusyRef = useRef(false);
  const navigate = useNavigate();

  useEffect(() => {
    const onCommentsUpdated = (event) => {
      const { postId, commentsCount } = event.detail || {};
      if (!postId || typeof commentsCount !== "number") return;
      setPosts((prev) =>
        prev.map((item) => (item.id === postId ? { ...item, commentsCount } : item))
      );
    };
    window.addEventListener("swish:post-comments-updated", onCommentsUpdated);
    return () => window.removeEventListener("swish:post-comments-updated", onCommentsUpdated);
  }, []);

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
      const following = profile.isFollowing || profile.followRequestStatus === "accepted";
      const pending = profile.followRequestStatus === "pending";
      // Cancel pending request, unfollow, or send follow/request depending on current state.
      const result =
        following || pending
          ? await unfollowUser(token, profile.id)
          : await followUser(token, profile.id);

      const nowFollowing = Boolean(result.data.isFollowing);
      const nextStatus = result.data.followRequestStatus || (nowFollowing ? "accepted" : "none");
      setProfile((p) => ({
        ...p,
        isFollowing: nowFollowing,
        followRequestStatus: nextStatus,
        isRestricted: !nowFollowing && Boolean(p.isPrivate) && !p.isMe,
        followersCount:
          nowFollowing === Boolean(p.isFollowing)
            ? p.followersCount
            : result.data.user?.followersCount ?? p.followersCount + (nowFollowing ? 1 : -1),
      }));
      if (typeof result.data.currentUserFollowingCount === "number") {
        setUser((prev) =>
          prev ? { ...prev, followingCount: result.data.currentUserFollowingCount } : prev
        );
      }
      if (result.message) setStatusMessage(result.message);
      if (!nowFollowing && !pending && nextStatus === "pending") setStatusMessage("Follow request sent.");
      // Re-fetch the profile to get the truth for restricted/private accounts.
      setReloadCount((c) => c + 1);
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

  const handleMessage = async () => {
    if (messageBusy) return;
    setMessageBusy(true);
    setActionError("");
    try {
      const res = await openConversation(token, profile.id);
      navigate(`/messages/${res.data.conversationId}`);
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setActionError(err.message || "Unable to open conversation.");
    } finally {
      setMessageBusy(false);
    }
  };

  const handleBlockToggle = async () => {
    if (!profile.isBlocked && !window.confirm(`Block @${profile.username}? They won't be able to follow you or message you.`)) {
      return;
    }
    setActionError("");
    try {
      if (profile.isBlocked) {
        await unblockUser(token, profile.id);
        setStatusMessage("User unblocked.");
      } else {
        await blockUser(token, profile.id);
        setStatusMessage("User blocked.");
      }
      setReloadCount((c) => c + 1);
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setActionError(err.message || "Unable to update block status.");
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
              <div className="profile-actions">
                <button
                  type="button"
                  className={profile.isFollowing || profile.followRequestStatus === "pending" ? "secondary-button" : "primary-button"}
                  disabled={followBusy}
                  onClick={toggleFollow}
                  aria-label={
                    profile.followRequestStatus === "pending" ? "Cancel follow request" : undefined
                  }
                >
                  {followBusy
                    ? "Please wait…"
                    : profile.isFollowing
                    ? "Following"
                    : profile.followRequestStatus === "pending"
                    ? "Requested"
                    : "Follow"}
                </button>
                {profile.isFollowing && !profile.isBlocked && (
                  <button type="button" className="secondary-button" disabled={messageBusy} onClick={handleMessage}>
                    {messageBusy ? "Opening…" : "Message"}
                  </button>
                )}
                <button type="button" className="secondary-button" onClick={handleBlockToggle}>
                  {profile.isBlocked ? "Unblock" : "Block"}
                </button>
              </div>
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
            {!profile.isRestricted && (
              <>
                <span>
                  <b>{profile.postsCount}</b> posts
                </span>
                <button type="button" className="count-button" onClick={() => setListKind("followers")}>
                  <b>{profile.followersCount}</b> followers
                </button>
              </>
            )}
            {/* The Following total is public on private accounts too; only the list is gated. */}
            <button
              type="button"
              className="count-button"
              onClick={() => {
                if (profile.isRestricted) {
                  setStatusMessage("Only followers can see who this account follows.");
                  return;
                }
                setListKind("following");
              }}
              aria-label={profile.isRestricted ? "Following count. Only followers can see the list." : undefined}
            >
              <b>{profile.followingCount}</b> following
            </button>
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

      {profile.isRestricted && !profile.isMe ? (
        <div className="profile-empty private-account-notice">
          <div className="empty-circle">🔒</div>
          <h2>This account is private</h2>
          <p>
            {profile.followRequestStatus === "pending"
              ? "Your follow request is pending. Posts will appear once it is accepted."
              : "Follow this account to see its photos and posts."}
          </p>
        </div>
      ) : (
      <>
      <div className="profile-tabs">
        <span>Posts</span>
      </div>

      {posts.length ? (
        <div className="profile-post-feed">
          {posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              captionFirst
              onChange={(id) => setPosts((current) => current.filter((item) => item.id !== id))}
            />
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
      </>
      )}

      {listKind && (
        <UserListModal
          title={listKind === "followers" ? "Followers" : "Following"}
          emptyText={listKind === "followers" ? "No followers yet." : "Not following anyone yet."}
          loadUsers={() =>
            listKind === "followers" ? getFollowers(token, profile.id) : getFollowing(token, profile.id)
          }
          onClose={() => {
            setListKind(null);
            // Counts may have changed inside the popup (follow/unfollow); refresh the profile.
            setReloadCount((c) => c + 1);
          }}
        />
      )}
    </section>
  );
}
