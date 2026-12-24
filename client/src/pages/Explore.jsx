import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../features/auth/authContext";
import { getExplorePosts } from "../features/posts/postsApi";
import { getSuggestions, searchUsers } from "../features/auth/usersApi";
import { resolveMediaUrl } from "../utils/mediaUrl";
import Avatar from "../components/Avatar";
import PostCard from "../components/PostCard";
import SocialIcon from "../components/SocialIcon";
import UserDirectoryList from "../components/UserDirectoryList";

const EXPLORE_PAGE_SIZE = 12;

function mergeUniquePosts(existing, incoming) {
  const seen = new Set(existing.map((item) => item.id));
  return [...existing, ...incoming.filter((item) => !seen.has(item.id))];
}

export default function Explore() {
  const { token, logout } = useAuth();
  const location = useLocation();

  const [posts, setPosts] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [viewMode, setViewMode] = useState("cards");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [loadMoreError, setLoadMoreError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [suggestions, setSuggestions] = useState([]);
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");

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
      getExplorePosts(token, { page: 1, limit: EXPLORE_PAGE_SIZE }),
      getSuggestions(token).catch(() => ({ data: { users: [] } })),
    ])
      .then(([exploreRes, suggestionsRes]) => {
        if (!active) return;
        setPosts(exploreRes.data.posts || []);
        setPage(exploreRes.data.pagination?.page || 1);
        setHasMore(Boolean(exploreRes.data.pagination?.hasMore));
        setSuggestions(suggestionsRes.data?.users || []);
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
        setError(err?.message || "Failed to load Explore posts.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, logout, reloadKey]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) return undefined;

    let active = true;
    const timer = setTimeout(() => {
      setSearching(true);
      setSearchError("");
      searchUsers(token, trimmed)
        .then((res) => {
          if (active) {
            setSearchResults(res.data.users || []);
            setSearchError("");
          }
        })
        .catch((err) => {
          if (!active) return;
          if (err?.status === 401) {
            logout();
            return;
          }
          setSearchResults([]);
          setSearchError(err?.message || "Failed to search campus profiles.");
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 250);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, token, logout]);

  function handleQueryChange(e) {
    const next = e.target.value;
    setQuery(next);
    if (!next.trim()) {
      setSearchResults([]);
      setSearching(false);
      setSearchError("");
    }
  }

  async function handleLoadMore() {
    if (loading || loadingMore || !hasMore || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError("");

    const nextPage = page + 1;
    try {
      const res = await getExplorePosts(token, { page: nextPage, limit: EXPLORE_PAGE_SIZE });
      if (!mountedRef.current) return;
      setPosts((prev) => mergeUniquePosts(prev, res.data.posts || []));
      setPage(res.data.pagination?.page || nextPage);
      setHasMore(Boolean(res.data.pagination?.hasMore));
    } catch (err) {
      if (!mountedRef.current) return;
      if (err?.status === 401) {
        logout();
        return;
      }
      setLoadMoreError(err?.message || "Failed to load more trending posts.");
    } finally {
      loadingMoreRef.current = false;
      if (mountedRef.current) {
        setLoadingMore(false);
      }
    }
  }

  return (
    <section className="page explore-page">
      <header className="explore-header">
        <div>
          <h1>Explore</h1>
          <p className="explore-subtitle">
            Discover trending campus posts and connect with verified students and faculty.
          </p>
        </div>
        <div className="explore-view-toggle" role="group" aria-label="Explore layout">
          <button
            type="button"
            className={`admin-tab ${viewMode === "grid" ? "active" : ""}`}
            onClick={() => setViewMode("grid")}
          >
            Grid
          </button>
          <button
            type="button"
            className={`admin-tab ${viewMode === "cards" ? "active" : ""}`}
            onClick={() => setViewMode("cards")}
          >
            Feed view
          </button>
        </div>
      </header>

      <div className="explore-discovery">
        <div className="search-box">
          <span aria-hidden="true">⌕</span>
          <input
            value={query}
            onChange={handleQueryChange}
            placeholder="Discover campus profiles by name or username"
            aria-label="Search campus profiles"
          />
        </div>

        {query.trim() ? (
          searching ? (
            <div className="explore-search-status">Searching campus directory…</div>
          ) : searchError ? (
            <p className="form-error" role="alert">{searchError}</p>
          ) : searchResults.length > 0 ? (
            <UserDirectoryList users={searchResults} />
          ) : (
            <p className="admin-empty-text">No matching campus profiles found.</p>
          )
        ) : suggestions.length > 0 ? (
          <div className="explore-people-strip">
            <span className="explore-strip-label">Campus profiles</span>
            <div className="explore-people-list">
              {suggestions.map((person) => (
                <Link
                  key={person.id}
                  to={`/profile/${person.username}`}
                  className="explore-person-chip"
                >
                  <Avatar user={person} size={32} />
                  <div>
                    <strong>{person.username}</strong>
                    <span>{person.name}</span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {loading ? (
        <div className="page-loading">Loading trending posts…</div>
      ) : error ? (
        <div className="page-empty">
          <h2>Unable to load Explore</h2>
          <p>{error}</p>
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              setLoading(true);
              setError("");
              setReloadKey((k) => k + 1);
            }}
          >
            Retry
          </button>
        </div>
      ) : posts.length === 0 ? (
        <div className="page-empty">
          <div className="empty-icon" style={{ margin: "0 auto 18px" }}>
            <SocialIcon name="compass" size={32} />
          </div>
          <h2>Nothing trending yet</h2>
          <p>When campus members post and engage, trending posts will appear here.</p>
          <Link to="/create" className="primary-button">Create a post</Link>
        </div>
      ) : viewMode === "cards" ? (
        <div className="explore-cards-column">
          {posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              captionFirst
              onChange={(id) => setPosts((items) => items.filter((p) => p.id !== id))}
            />
          ))}
        </div>
      ) : (
        <div className="explore-grid">
          {posts.map((post) => (
            <article className="explore-tile" key={post.id}>
              <Link
                to={`/post/${post.id}`}
                state={post.image ? { backgroundLocation: location } : undefined}
                className="explore-tile-link"
              >
                {post.image ? (
                  <img
                    src={resolveMediaUrl(post.image)}
                    alt={post.caption || `Post by @${post.user?.username || "campus member"}`}
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <div className="grid-text">{post.caption}</div>
                )}
                <div className="explore-tile-meta">
                  <span>@{post.user?.username}</span>
                  <span>
                    ♥ {post.likesCount} · 💬 {post.commentsCount}
                  </span>
                </div>
              </Link>
            </article>
          ))}
        </div>
      )}

      {!loading && !error && posts.length > 0 && (
        <>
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
          {hasMore && (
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
          )}
        </>
      )}
    </section>
  );
}
