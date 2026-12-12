import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../features/auth/authContext";
import { getFeed } from "../features/posts/postsApi";
import { getSuggestions } from "../features/auth/usersApi";
import PostCard from "../components/PostCard";
import Avatar from "../components/Avatar";
import SocialIcon from "../components/SocialIcon";

const FEED_PAGE_SIZE = 10;

function mergeUniquePosts(existing, incoming) {
  const seen = new Set(existing.map((item) => item.id));
  const next = incoming.filter((item) => !seen.has(item.id));
  return [...existing, ...next];
}

export default function Home() {
  const { token, user, logout } = useAuth();
  const [posts, setPosts] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [error, setError] = useState("");
  const [loadMoreError, setLoadMoreError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const loadingMoreRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;

    Promise.all([
      getFeed(token, { page: 1, limit: FEED_PAGE_SIZE }),
      getSuggestions(token).catch(() => ({ data: { users: [] } })),
    ])
      .then(([feed, suggested]) => {
        if (!active) return;
        setPosts(feed.data.posts || []);
        setPage(feed.data.pagination?.page || 1);
        setHasMore(Boolean(feed.data.pagination?.hasMore));
        setSuggestions(suggested.data?.users || []);
        setError("");
        setLoadMoreError("");
      })
      .catch((err) => {
        if (!active) return;
        if (err?.status === 401) {
          logout();
          return;
        }
        setPosts([]);
        setHasMore(false);
        setError(err?.message || "Failed to load your feed.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, logout, reloadKey]);

  async function handleLoadMore() {
    if (loading || loadingMore || !hasMore || loadingMoreRef.current) return;

    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError("");

    const nextPage = page + 1;
    try {
      const feed = await getFeed(token, { page: nextPage, limit: FEED_PAGE_SIZE });
      if (!mountedRef.current) return;
      const incoming = feed.data.posts || [];
      setPosts((prev) => mergeUniquePosts(prev, incoming));
      setPage(feed.data.pagination?.page || nextPage);
      setHasMore(Boolean(feed.data.pagination?.hasMore));
    } catch (err) {
      if (!mountedRef.current) return;
      if (err?.status === 401) {
        logout();
        return;
      }
      setLoadMoreError(err?.message || "Failed to load more posts.");
    } finally {
      loadingMoreRef.current = false;
      if (mountedRef.current) {
        setLoadingMore(false);
      }
    }
  }

  function handleRetryInitial() {
    setLoading(true);
    setError("");
    setLoadMoreError("");
    setReloadKey((k) => k + 1);
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    getFeed(token, feedScope)
      .then((feed) => {
        if (!active) return;
        setPosts(feed?.data?.posts || []);
      })
      .catch((err) => {
        if (!active) return;
        setPosts([]);
        setError(err.message || "Failed to load feed");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, feedScope, reloadKey]);

  return (
    <div className="home-layout">
      <section className="feed-column">
        {loading ? (
          <div className="page-loading">Loading your feed…</div>
        ) : error ? (
          <div className="feed-empty">
            <h1>Unable to load feed</h1>
            <p>{error}</p>
            <button type="button" className="primary-button" onClick={handleRetryInitial}>
              Retry
            </button>
          </div>
        ) : posts.length ? (
          <>
            {posts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                onChange={(id) => setPosts((items) => items.filter((p) => p.id !== id))}
              />
            ))}

            {loadMoreError && (
              <div className="feed-inline-error" role="alert">
                <span>{loadMoreError}</span>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={loadingMore}
                  onClick={handleLoadMore}
                >
                  Retry
                </button>
              </div>
            )}

            {hasMore ? (
              <div className="feed-load-more">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={loadingMore}
                  onClick={handleLoadMore}
                >
                  {loadingMore ? "Loading…" : "Load more"}
                </button>
              </div>
            ) : (
              <p className="feed-end-note">You're all caught up.</p>
            )}
          </>
        ) : (
          <div className="feed-empty">
            <div className="empty-icon">
              <SocialIcon name="home" size={34} />
            </div>
            <h1>Your feed is empty</h1>
            <p>Posts from people you follow will appear here.</p>
            <Link className="primary-button" to="/search">
              Find people
            </Link>
          </div>
        )}
      </section>

      <aside className="home-aside">
        <Link to="/profile" className="account-row">
          <Avatar user={user} size={50} />
          <div>
            <strong>{user?.username}</strong>
            <span>{user?.name}</span>
          </div>
        </Link>
        {suggestions.length > 0 && (
          <>
            <div className="aside-heading">
              <span>Suggested for you</span>
            </div>
            <div className="suggestion-list">
              {suggestions.map((person) => (
                <Link
                  to={`/profile/${person.username}`}
                  className="account-row suggestion"
                  key={person.id}
                >
                  <Avatar user={person} size={38} />
                  <div>
                    <strong>{person.username}</strong>
                    <span>{person.name}</span>
                  </div>
                </Link>
              ))}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
