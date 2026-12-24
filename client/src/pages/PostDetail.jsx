import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../features/auth/authContext";
import { getPost } from "../features/posts/postsApi";
import PostCard from "../components/PostCard";

export default function PostDetail() {
  const { id } = useParams();
  const { token, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [post, setPost] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const closePost = useCallback(() => {
    if (location.state?.backgroundLocation) {
      navigate(-1);
    } else {
      navigate("/home");
    }
  }, [location.state, navigate]);

  useEffect(() => {
    if (!token || !id) return undefined;
    let active = true;

    getPost(token, id)
      .then((r) => {
        if (!active) return;
        setPost(r.data.post);
        setError("");
      })
      .catch((err) => {
        if (!active) return;
        if (err?.status === 401) {
          logout();
          return;
        }
        setPost(null);
        setError(err?.status !== 404 ? err?.message || "Failed to load post." : "");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, id, logout, reloadKey]);

  useEffect(() => {
    if (!post?.image) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") closePost();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [post?.image, closePost]);

  if (loading) return <div className="page-loading">Loading post…</div>;

  if (error) {
    return (
      <div className="page-empty">
        <h2>Unable to load post</h2>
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
    );
  }

  return post ? post.image ? (
    <div className="post-detail-overlay" onClick={closePost}>
      <div className="post-detail-shell" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="post-detail-close" onClick={closePost} aria-label="Close comments">
          <span aria-hidden="true">×</span>
        </button>
        <section
          className="post-detail-dialog"
          role="dialog"
          aria-modal="true"
          aria-label={`Post by ${post.user?.username || "campus member"}`}
        >
          <PostCard post={post} showComments onChange={() => navigate("/home", { replace: true })} />
        </section>
      </div>
    </div>
  ) : (
    <section className="detail-wrap post-detail-text">
      <PostCard post={post} showComments onChange={() => navigate("/home")} />
    </section>
  ) : (
    <div className="page-empty">
      <h2>Post not found</h2>
    </div>
  );
}
