import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Avatar from "../components/Avatar";
import SocialIcon from "../components/SocialIcon";
import { useAuth } from "../features/auth/authContext";
import {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../features/notifications/notificationsApi";
import { acceptFollowRequest, rejectFollowRequest } from "../features/auth/relationshipApi";
import { resolveMediaUrl } from "../utils/mediaUrl";

const PAGE_SIZE = 15;

function formatNotificationTime(isoDate) {
  if (!isoDate) return "";
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return "";

  const diffSeconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSeconds < 60) return "Just now";
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

function describeNotification(notification) {
  if (notification.type === "like") {
    return "liked your post";
  }
  if (notification.type === "comment") {
    return "commented on your post";
  }
  if (notification.type === "follow_request") {
    return "requested to follow you";
  }
  if (notification.type === "follow_request_accepted") {
    return "accepted your follow request";
  }
  if (notification.type === "message") {
    return "sent you a message";
  }
  return "started following you";
}

function getDestination(notification) {
  if (notification.type === "message") {
    return "/messages";
  }
  if ((notification.type === "like" || notification.type === "comment") && notification.post?._id) {
    return `/post/${notification.post._id}`;
  }
  if (notification.actor?.username) {
    return `/profile/${notification.actor.username}`;
  }
  return "/notifications";
}

export default function Notifications() {
  const { token, logout } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [activeFilter, setActiveFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);
  const [requestBusyId, setRequestBusyId] = useState(null);

  const loadingMoreRef = useRef(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;

    getNotifications(token, {
      page: 1,
      limit: PAGE_SIZE,
      unreadOnly: activeFilter === "unread",
    })
      .then((res) => {
        if (cancelled) return;
        const data = res?.data || {};
        setNotifications(data.notifications || []);
        setUnreadCount(Number(data.unreadCount || 0));
        setPage(1);
        setHasMore(Boolean(data.pagination?.hasMore));
        setError("");
      })
      .catch((err) => {
        if (cancelled) return;
        if (err?.status === 401) {
          logout();
          return;
        }
        setError(err?.message || "Failed to load notifications.");
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, activeFilter, reloadTick, logout]);

  const notifyBadgeSync = () => {
    window.dispatchEvent(new Event("swish:notifications-updated"));
  };

  const handleFilterChange = (nextFilter) => {
    if (nextFilter === activeFilter) return;
    setLoading(true);
    setError("");
    setActionError("");
    setActiveFilter(nextFilter);
  };

  const handleRetry = () => {
    setLoading(true);
    setError("");
    setActionError("");
    setReloadTick((prev) => prev + 1);
  };

  const handleLoadMore = async () => {
    if (loadingMoreRef.current || !hasMore || !token) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setActionError("");

    const nextPage = page + 1;
    try {
      const res = await getNotifications(token, {
        page: nextPage,
        limit: PAGE_SIZE,
        unreadOnly: activeFilter === "unread",
      });
      const data = res?.data || {};
      const incoming = data.notifications || [];
      setNotifications((prev) => {
        const seen = new Set(prev.map((item) => item._id));
        const uniqueIncoming = incoming.filter((item) => !seen.has(item._id));
        return [...prev, ...uniqueIncoming];
      });
      setUnreadCount(Number(data.unreadCount || 0));
      setPage(nextPage);
      setHasMore(Boolean(data.pagination?.hasMore));
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setActionError(err?.message || "Failed to load more notifications.");
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  };

  const handleMarkRead = async (notification) => {
    if (!token || notification.isRead || busyId === notification._id) return;
    setBusyId(notification._id);
    setActionError("");

    try {
      const res = await markNotificationRead(token, notification._id);
      const nextUnread = Number(res?.data?.unreadCount ?? Math.max(0, unreadCount - 1));
      const updated = res?.data?.notification;
      setUnreadCount(nextUnread);
      setNotifications((prev) => {
        if (activeFilter === "unread") {
          return prev.filter((item) => item._id !== notification._id);
        }
        return prev.map((item) =>
          item._id === notification._id
            ? { ...item, isRead: true, readAt: updated?.readAt || new Date().toISOString() }
            : item
        );
      });
      notifyBadgeSync();
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setActionError(err?.message || "Failed to mark notification as read.");
    } finally {
      setBusyId(null);
    }
  };

  // Accept or reject a follow request from the feed. The row is removed as soon as the
  // server confirms, and the unread badge is refreshed, so nothing stale stays on screen.
  const handleRequestAction = async (notification, action) => {
    if (!token || requestBusyId) return;
    if (!notification.followRequestId) {
      setNotifications((prev) => prev.filter((item) => item._id !== notification._id));
      return;
    }
    setRequestBusyId(notification._id);
    setActionError("");
    try {
      if (action === "accept") {
        await acceptFollowRequest(token, notification.followRequestId);
      } else {
        await rejectFollowRequest(token, notification.followRequestId);
      }
      setNotifications((prev) => prev.filter((item) => item._id !== notification._id));
      if (!notification.isRead) {
        setUnreadCount((count) => Math.max(0, count - 1));
      }
      notifyBadgeSync();
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      // 404 means the request was already accepted, rejected or cancelled elsewhere.
      if (err?.status === 404) {
        setNotifications((prev) => prev.filter((item) => item._id !== notification._id));
        setActionError("That follow request was already handled.");
        notifyBadgeSync();
      } else {
        setActionError(err?.message || "Could not update this follow request.");
      }
    } finally {
      setRequestBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (!token || markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    setActionError("");

    try {
      await markAllNotificationsRead(token);
      setUnreadCount(0);
      setNotifications((prev) => {
        if (activeFilter === "unread") {
          return [];
        }
        const now = new Date().toISOString();
        return prev.map((item) => (item.isRead ? item : { ...item, isRead: true, readAt: now }));
      });
      if (activeFilter === "unread") {
        setHasMore(false);
      }
      notifyBadgeSync();
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setActionError(err?.message || "Failed to mark all notifications as read.");
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <section className="notifications-page">
      <header className="notifications-header">
        <div>
          <h1>Notifications</h1>
          <p className="muted-copy">
            {unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}
          </p>
        </div>
        <div className="notifications-header-actions">
          <div className="notifications-filters" role="tablist" aria-label="Filter notifications">
            <button
              type="button"
              role="tab"
              aria-selected={activeFilter === "all"}
              className={`notifications-tab ${activeFilter === "all" ? "active" : ""}`}
              onClick={() => handleFilterChange("all")}
            >
              All
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeFilter === "unread"}
              className={`notifications-tab ${activeFilter === "unread" ? "active" : ""}`}
              onClick={() => handleFilterChange("unread")}
            >
              Unread
            </button>
          </div>
          <button
            type="button"
            className="secondary-button"
            onClick={handleMarkAllRead}
            disabled={markingAll || unreadCount === 0}
          >
            {markingAll ? "Marking..." : "Mark all as read"}
          </button>
        </div>
      </header>

      {actionError && <p className="feed-inline-error">{actionError}</p>}

      {loading ? (
        <div className="notifications-status" aria-live="polite">
          Loading notifications...
        </div>
      ) : error ? (
        <div className="notifications-empty">
          <div className="large-empty-icon">
            <SocialIcon name="bell" size={38} />
          </div>
          <h2>Could not load notifications</h2>
          <p>{error}</p>
          <button type="button" className="primary-button" onClick={handleRetry}>
            Retry
          </button>
        </div>
      ) : notifications.length === 0 ? (
        <div className="notifications-empty">
          <div className="large-empty-icon">
            <SocialIcon name="bell" size={38} />
          </div>
          <h2>
            {activeFilter === "unread" ? "No unread notifications" : "No notifications yet"}
          </h2>
          <p>
            {activeFilter === "unread"
              ? "You have read every notification in your inbox."
              : "When someone likes, comments on your posts, or follows you, it will appear here."}
          </p>
        </div>
      ) : (
        <>
          <ul className="notifications-list">
            {notifications.map((item) => {
              const destination = getDestination(item);
              const actorUsername = item.actor?.username || "unknown";
              const postThumb = item.post?.image ? resolveMediaUrl(item.post.image) : "";

              if (item.type === "follow_request") {
                const busy = requestBusyId === item._id;
                return (
                  <li
                    key={item._id}
                    className={`notification-item notification-request ${item.isRead ? "read" : "unread"}`}
                  >
                    <Link
                      to={`/profile/${actorUsername}`}
                      className="notification-avatar-link"
                      aria-label={`View @${actorUsername}'s profile`}
                    >
                      <Avatar user={item.actor} size={44} />
                    </Link>

                    <div className="notification-body">
                      <div className="notification-text">
                        <Link to={`/profile/${actorUsername}`} className="notification-actor">
                          {item.actor?.name || actorUsername}
                        </Link>{" "}
                        <span>requested to follow you</span>
                      </div>
                      <div className="notification-meta">
                        <Link to={`/profile/${actorUsername}`} className="notification-actor-handle">
                          @{actorUsername}
                        </Link>
                        <span className="notification-time">{formatNotificationTime(item.createdAt)}</span>
                      </div>

                      {item.followRequestId ? (
                        <div className="request-actions">
                          <button
                            type="button"
                            className="primary-button request-action"
                            onClick={() => handleRequestAction(item, "accept")}
                            disabled={busy}
                          >
                            {busy ? "Working…" : "Accept"}
                          </button>
                          <button
                            type="button"
                            className="secondary-button request-action"
                            onClick={() => handleRequestAction(item, "reject")}
                            disabled={busy}
                          >
                            Reject
                          </button>
                        </div>
                      ) : (
                        <p className="notification-excerpt">This request is no longer pending.</p>
                      )}
                    </div>
                  </li>
                );
              }

              return (
                <li
                  key={item._id}
                  className={`notification-item ${item.isRead ? "read" : "unread"}`}
                >
                  <Link
                    to={`/profile/${actorUsername}`}
                    className="notification-avatar-link"
                    aria-label={`View @${actorUsername}'s profile`}
                  >
                    <Avatar user={item.actor} size={44} />
                  </Link>

                  <div className="notification-body">
                    <div className="notification-text">
                      <Link
                        to={`/profile/${actorUsername}`}
                        className="notification-actor"
                      >
                        @{actorUsername}
                      </Link>{" "}
                      <span>{describeNotification(item)}</span>
                    </div>

                    {item.type === "comment" && item.commentExcerpt && (
                      <p className="notification-excerpt">“{item.commentExcerpt}”</p>
                    )}

                    <div className="notification-meta">
                      <span className="notification-time">
                        {formatNotificationTime(item.createdAt)}
                      </span>
                      <Link
                        to={destination}
                        className="notification-open-link"
                        onClick={() => {
                          if (!item.isRead) {
                            handleMarkRead(item);
                          }
                        }}
                      >
                        {item.type === "follow" || item.type === "follow_request_accepted"
                          ? "View profile"
                          : item.type === "message"
                            ? "Open messages"
                            : "View post"}
                      </Link>
                    </div>
                  </div>

                  <div className="notification-aside">
                    {postThumb && (
                      <Link
                        to={destination}
                        className="notification-thumb-link"
                        onClick={() => {
                          if (!item.isRead) {
                            handleMarkRead(item);
                          }
                        }}
                      >
                        <img
                          src={postThumb}
                          alt={
                            item.post?.caption
                              ? `Post: ${item.post.caption.slice(0, 60)}`
                              : "Related post"
                          }
                          className="notification-thumb"
                          loading="lazy"
                          decoding="async"
                        />
                      </Link>
                    )}
                    {!item.isRead && (
                      <button
                        type="button"
                        className="notification-read-btn"
                        onClick={() => handleMarkRead(item)}
                        disabled={busyId === item._id}
                        aria-label="Mark notification as read"
                        title="Mark as read"
                      >
                        <span className="unread-dot" aria-hidden="true" />
                        <span>{busyId === item._id ? "..." : "Mark read"}</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {hasMore && (
            <div className="notifications-load-more">
              <button
                type="button"
                className="secondary-button"
                onClick={handleLoadMore}
                disabled={loadingMore}
              >
                {loadingMore ? "Loading..." : "Load more"}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
