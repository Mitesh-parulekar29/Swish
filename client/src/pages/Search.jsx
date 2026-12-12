import { useEffect, useState } from "react";
import { useAuth } from "../features/auth/authContext";
import { searchUsers } from "../features/auth/usersApi";
import UserDirectoryList from "../components/UserDirectoryList";

export default function Search() {
  const { token, logout } = useAuth();
  const [query, setQuery] = useState("");
  const [selectedTag, setSelectedTag] = useState(initialTag);
  const [users, setUsers] = useState([]);
  const [explorePosts, setExplorePosts] = useState([]);
  const [popularTags, setPopularTags] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) return undefined;

    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      setError("");
      searchUsers(token, trimmed)
        .then((r) => {
          if (active) {
            setUsers(r.data.users);
            setError("");
          }
        })
        .catch((err) => {
          if (!active) return;
          if (err?.status === 401) {
            logout();
            return;
          }
          setUsers([]);
          setError(err?.message || "Failed to search campus users.");
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 250);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, token, logout]);

  function handleQueryChange(e) {
    const nextQuery = e.target.value;
    setQuery(nextQuery);
    if (!nextQuery.trim()) {
      setUsers([]);
      setLoading(false);
      setError("");
    }
  }

  return (
    <section className="page narrow-page">
      <h1>Search</h1>
      <div className="search-box">
        <span aria-hidden="true">⌕</span>
        <input
          autoFocus
          value={query}
          onChange={handleQueryChange}
          placeholder="Search people"
          aria-label="Search people by name or username"
        />
      </div>
      {!query.trim() ? (
        <div className="page-empty">
          <h2>Find people on Swish</h2>
          <p>Search by name or username.</p>
        </div>
      ) : loading ? (
        <div className="page-loading">Searching…</div>
      ) : error ? (
        <div className="page-empty">
          <h2>Unable to search</h2>
          <p>{error}</p>
        </div>
      ) : users.length ? (
        <UserDirectoryList users={users} />
      ) : (
        <div className="page-empty">
          <h2>No users found</h2>
          <p>Try another name or username.</p>
        </div>
      )}
    </section>
  );
}
