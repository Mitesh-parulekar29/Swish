import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import Avatar from "./Avatar";
import SocialIcon from "./SocialIcon";
import { resolveMediaUrl } from "../utils/mediaUrl";
import { addComment, deletePost, reportPost, toggleLike } from "../features/posts/postsApi";
import { useAuth } from "../features/auth/authContext";

const REPORT_REASONS = [
  ["spam", "Spam"],
  ["harassment", "Harassment"],
  ["inappropriate_content", "Inappropriate content"],
  ["misinformation", "Misinformation"],
  ["hate_speech", "Hate speech"],
  ["other", "Other"],
];

function timeAgo(value) {
  if (!value) return "";
  const diff = Math.max(1, Date.now() - new Date(value).getTime());
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

export default function PostCard({ post, onChange, showComments = false }) {
  const { token, user, logout } = useAuth();
  const [liked, setLiked] = useState(Boolean(post.isLiked));
  const [likes, setLikes] = useState(post.likesCount || 0);
  const [comment, setComment] = useState("");
  const [comments, setComments] = useState(() =>
    Array.isArray(post.comments) ? post.comments : []
  );
  const [commentsCount, setCommentsCount] = useState(post.commentsCount || 0);
  const [likeBusy, setLikeBusy] = useState(false);
  const [commentBusy, setCommentBusy] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("spam");
  const [reportDescription, setReportDescription] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportSuccess, setReportSuccess] = useState("");

  const likeRef = useRef(false);
  const commentRef = useRef(false);
  const deleteRef = useRef(false);
  const reportRef = useRef(false);

  const isOwnPost = user?.username === post.user?.username;

  const like = async () => {
    if (likeRef.current) return;
    likeRef.current = true;
    setLikeBusy(true);
    setActionError("");
    try {
      const result = await toggleLike(token, post.id);
      setLiked(Boolean(result.data.liked));
      setLikes(result.data.likesCount);
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setActionError(err.message || "Failed to update like.");
    } finally {
      likeRef.current = false;
      setLikeBusy(false);
    }
  };

  const commentSubmit = async (e) => {
    e.preventDefault();
    if (commentRef.current) return;

    const trimmed = comment.trim();
    if (!trimmed) {
      setActionError("Comment cannot be empty.");
      return;
    }
    if (trimmed.length > 1000) {
      setActionError("Comment must be 1000 characters or fewer.");
      return;
    }

    commentRef.current = true;
    setCommentBusy(true);
    setActionError("");
    try {
      const result = await addComment(token, post.id, trimmed);
      setCommentsCount(result.data.commentsCount);
      if (result.data.comment) {
        setComments((prev) => {
          const exists = prev.some((c) => c.id === result.data.comment.id);
          return exists ? prev : [...prev, result.data.comment];
        });
      }
      setComment("");
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setActionError(err.message || "Failed to add comment.");
    } finally {
      commentRef.current = false;
      setCommentBusy(false);
    }
  };

  const remove = async () => {
    if (deleteRef.current || !window.confirm("Delete this post?")) return;
    deleteRef.current = true;
    setDeleteBusy(true);
    setActionError("");
    try {
      await deletePost(token, post.id);
      onChange?.(post.id);
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setActionError(err.message || "Failed to delete post.");
    } finally {
      deleteRef.current = false;
      setDeleteBusy(false);
    }
  };

  const submitReport = async (e) => {
    e.preventDefault();
    if (reportRef.current) return;

    if (reportDescription.trim().length > 500) {
      setActionError("Report description must be 500 characters or fewer.");
      return;
    }

    reportRef.current = true;
    setReportBusy(true);
    setActionError("");
    setReportSuccess("");

    try {
      const result = await reportPost(token, post.id, {
        reason: reportReason,
        description: reportDescription.trim(),
      });
      setReportSuccess(result.message || "Report submitted for administrator review.");
      setReportOpen(false);
      setReportDescription("");
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setActionError(err.message || "Failed to submit report.");
    } finally {
      reportRef.current = false;
      setReportBusy(false);
    }
  };

  return (
    <article className="post-card">
      <div className="post-header">
        <Link to={`/profile/${post.user.username}`} className="user-inline">
          <Avatar user={post.user} size={42} />
          <div>
            <strong>{post.user.username}</strong>
            <span>{timeAgo(post.createdAt)}</span>
          </div>
        </Link>
        <div className="button-row">
          {isOwnPost ? (
            <button
              type="button"
              className="icon-button"
              onClick={remove}
              disabled={deleteBusy}
              title="Delete post"
              aria-label="Delete post"
            >
              •••
            </button>
          ) : (
            <button
              type="button"
              className="post-report-trigger"
              onClick={() => {
                setReportOpen((prev) => !prev);
                setActionError("");
                setReportSuccess("");
              }}
            >
              {reportOpen ? "Cancel" : "Report"}
            </button>
          )}
        </div>
      </div>

      {reportOpen && !isOwnPost && (
        <form className="post-report-panel" onSubmit={submitReport}>
          <label>
            Report reason
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              disabled={reportBusy}
            >
              {REPORT_REASONS.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <label>
            Details (optional)
            <textarea
              value={reportDescription}
              onChange={(e) => setReportDescription(e.target.value)}
              placeholder="Briefly describe the issue…"
              maxLength={500}
              rows={2}
              disabled={reportBusy}
            />
          </label>
          <div className="button-row">
            <button type="submit" className="primary-button" disabled={reportBusy}>
              {reportBusy ? "Submitting…" : "Submit report"}
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={reportBusy}
              onClick={() => setReportOpen(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {post.image && (
        <img
          className="post-image"
          src={resolveMediaUrl(post.image)}
          alt={post.caption || `Post by @${post.user?.username || "campus member"}`}
          loading={showComments ? "eager" : "lazy"}
          decoding="async"
          onDoubleClick={like}
        />
      )}

export default function PostCard({ post, onChange }) {
  const { token, user } = useAuth();
  const toast = useToast();
  const [liked, setLiked] = useState(post.isLiked);
  const [likes, setLikes] = useState(post.likesCount || 0);

  // All comments (top-level + replies) as a flat list keyed by _id
  const [comments, setComments] = useState(post.comments || []);
  const [commentsCount, setCommentsCount] = useState(
    post.commentsCount ||
      (post.comments ? post.comments.filter((c) => !c.parentId).length : 0)
  );
  const [showComments, setShowComments] = useState(false);

  // Reply state: { parentId: string, replyToUsername: string } | null
  const [replyTarget, setReplyTarget] = useState(null);

  const [commentText, setCommentText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [commentError, setCommentError] = useState("");

  const [showLikersModal, setShowLikersModal] = useState(false);
  const [likersList, setLikersList] = useState([]);
  const [loadingLikers, setLoadingLikers] = useState(false);
  const [busy, setBusy] = useState(false);

  const inputRef = useRef(null);

  /* ---- Post like ---- */
  const likePost = async () => {
    if (busy) return;
    setBusy(true);
    const nextLiked = !liked;
    setLiked(nextLiked);
    setLikes((prev) => (nextLiked ? prev + 1 : Math.max(0, prev - 1)));
    try {
      const result = await toggleLike(token, post.id || post._id);
      if (result?.data) {
        setLiked(result.data.liked);
        setLikes(result.data.likesCount);
      }
    } catch {
      setLiked(liked);
      setLikes(likes);
      toast.error("Could not update your like. Try again.");
    } finally {
      setBusy(false);
    }
  };

  /* ---- Likers modal ---- */
  const handleOpenLikers = async () => {
    setShowLikersModal(true);
    setLoadingLikers(true);
    try {
      const res = await getPostLikes(token, post.id || post._id);
      setLikersList(res?.data?.users || []);
    } catch {
      setLikersList([]);
      toast.error("Could not load likes.");
    } finally {
      setLoadingLikers(false);
    }
  };

  /* ---- Comment like toggle (callback from CommentRow) ---- */
  const handleCommentLikeToggle = (commentId, liked, likesCount) => {
    setComments((prev) =>
      prev.map((c) =>
        (c._id || c.id) === commentId ? { ...c, isLiked: liked, likesCount } : c
      )
    );
  };

  /* ---- Reply click: set reply target and focus input ---- */
  const handleReplyClick = (username, commentId, commentParentId) => {
    // Always attach to the top-level parent (Instagram style: replies are flat under one thread)
    const effectiveParentId = commentParentId || commentId;
    setReplyTarget({ parentId: effectiveParentId, replyToUsername: username });
    setCommentText(`@${username} `);
    setShowComments(true);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  /* ---- Cancel reply ---- */
  const cancelReply = () => {
    setReplyTarget(null);
    setCommentText("");
  };

  /* ---- Submit comment or reply ---- */
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!commentText.trim() || submitting) return;
    setSubmitting(true);
    setCommentError("");
    const textToSend = commentText.trim();
    setCommentText("");
    const parentId = replyTarget?.parentId || null;
    setReplyTarget(null);

    try {
      const result = await addComment(token, post.id || post._id, textToSend, parentId);
      if (result?.data) {
        if (result.data.commentsCount !== undefined) {
          setCommentsCount(result.data.commentsCount);
        }
        if (result.data.comment) {
          setComments((prev) => [...prev, result.data.comment]);
        } else {
          // Fallback: build optimistic comment
          setComments((prev) => [
            ...prev,
            {
              _id: `temp-${Date.now()}`,
              text: textToSend,
              parentId: parentId || null,
              createdAt: new Date().toISOString(),
              likesCount: 0,
              isLiked: false,
              user: {
                id: user?.id || user?._id,
                _id: user?.id || user?._id,
                name: user?.name,
                username: user?.username,
                profileImage: user?.profileImage,
              },
            },
          ]);
        }
        setShowComments(true);
      }
    } catch (err) {
      setCommentError(err.message || "Failed to post comment");
      toast.error(err.message || "Failed to post comment");
      setCommentText(textToSend);
      setReplyTarget(parentId ? { parentId, replyToUsername: "" } : null);
    } finally {
      setSubmitting(false);
    }
  };

  /* ---- Delete comment ---- */
  const handleDeleteComment = async (commentId) => {
    try {
      const res = await deleteComment(token, post.id || post._id, commentId);
      // Remove the comment and all its replies
      setComments((prev) =>
        prev.filter((c) => {
          const id = c._id || c.id;
          return id !== commentId && String(c.parentId) !== String(commentId);
        })
      );
      if (res?.data?.commentsCount !== undefined) {
        setCommentsCount(res.data.commentsCount);
      } else {
        setCommentsCount((prev) => Math.max(0, prev - 1));
      }
      toast.success("Comment deleted");
    } catch (err) {
      console.error(err);
      toast.error(err.message || "Could not delete comment");
    }
  };

  /* ---- Delete post ---- */
  const handleDeletePost = async () => {
    if (!window.confirm("Delete this post?")) return;
    try {
      await deletePost(token, post.id || post._id);
      onChange?.(post.id || post._id);
      toast.success("Post deleted");
    } catch (err) {
      toast.error(err.message || "Could not delete post");
    }
  };

  /* ---- Caption rendering (hashtag links) ---- */
  const renderCaption = (text) => {
    if (!text) return null;
    return text.split(/(#[a-zA-Z0-9_-]+)/g).map((part, i) =>
      part.startsWith("#") ? (
        <Link
          key={i}
          to={`/search?tag=${encodeURIComponent(part.replace("#", ""))}`}
          style={{ color: "#2563eb", fontWeight: 600, textDecoration: "none" }}
        >
          {part}{" "}
        </Link>
      ) : (
        part
      )
    );
  };

  /* ---- Organize comments into top-level + replies ---- */
  const topLevel = comments.filter((c) => !c.parentId);
  const repliesFor = (parentId) =>
    comments.filter((c) => c.parentId && String(c.parentId) === String(parentId));

  return (
    <article className="post-card">
      {/* ── Post header ── */}
      <div className="post-header">
        <Link to={`/profile/${post.user?.username}`} className="user-inline">
          <Avatar user={post.user} size={42} />
          <div>
            <strong>{post.user?.username || "member"}</strong>
            <span>{timeAgo(post.createdAt)}</span>
          </div>
        </Link>
        {user?.username === post.user?.username && (
          <button className="icon-button" onClick={handleDeletePost} title="Delete post">
            •••
          </button>
        )}
      </div>

      {/* ── Post image ── */}
      {post.image && (
        <img
          className="post-image"
          src={mediaUrl(post.image)}
          alt="Post"
          onDoubleClick={likePost}
          onError={(e) => { e.currentTarget.style.display = "none"; }}
        />
      )}

      {/* ── Action buttons ── */}
      <div className="post-actions">
        <button
          className={`icon-button ${liked ? "liked" : ""}`}
          onClick={like}
          disabled={likeBusy}
          aria-label={liked ? "Unlike" : "Like"}
        >
          <SocialIcon name="heart" />
        </button>
        <Link to={`/post/${post.id}`} className="icon-button" aria-label="Comment">
          <SocialIcon name="message" />
        </Link>
        <span className="action-spacer" />
        <span className="post-time">{timeAgo(post.createdAt)}</span>
      </div>

      <div className="post-meta">
        <strong>
          {likes} {likes === 1 ? "like" : "likes"}
        </strong>
      </div>
      {post.caption && (
        <p className="post-caption">
          <strong>{post.user.username}</strong> {post.caption}
        </p>
      )}
      {!showComments && commentsCount > 0 && (
        <Link to={`/post/${post.id}`} className="comments-link">
          View all {commentsCount} {commentsCount === 1 ? "comment" : "comments"}
        </Link>
      )}

      {showComments && (
        <div className="post-comments-section">
          <p className="comments-heading">
            {commentsCount} {commentsCount === 1 ? "comment" : "comments"}
          </p>
          {comments.length > 0 ? (
            <ul className="post-comments-list">
              {comments.map((item) => (
                <li className="post-comment-item" key={item.id}>
                  {item.user ? (
                    <Link to={`/profile/${item.user.username}`} className="comment-author-link">
                      <Avatar user={item.user} size={28} />
                      <strong>{item.user.username}</strong>
                    </Link>
                  ) : (
                    <strong>campus_member</strong>
                  )}
                  <span className="comment-text">{item.text}</span>
                  {item.createdAt && <span className="comment-time">{timeAgo(item.createdAt)}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="comment-empty">No comments yet. Be the first to comment.</p>
          )}
        </div>
      )}

      {reportSuccess && <p className="form-success">{reportSuccess}</p>}
      {actionError && (
        <p className="form-error" role="alert">
          {actionError}
        </p>
      )}
      <form className="comment-form" onSubmit={commentSubmit}>
        <input
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Add a comment…"
          maxLength={1000}
          disabled={commentBusy}
          aria-label="Add a comment"
        />
        <button
          type="submit"
          className="comment-submit-button"
          disabled={commentBusy || !comment.trim()}
        >
          {commentBusy ? "Posting…" : "Post"}
        </button>
      </form>

      {/* ── Likers modal ── */}
      {showLikersModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.6)",
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
          onClick={() => setShowLikersModal(false)}
        >
          <div
            style={{
              background: "var(--bg)",
              color: "var(--text)",
              borderRadius: 14,
              width: "100%",
              maxWidth: 380,
              maxHeight: "70vh",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              boxShadow: "0 10px 30px rgba(0,0,0,0.3)",
              border: "1px solid var(--line)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "14px 18px",
                borderBottom: "1px solid var(--line)",
              }}
            >
              <strong style={{ fontSize: 15 }}>Likes</strong>
              <button
                onClick={() => setShowLikersModal(false)}
                style={{ border: "none", background: "none", fontSize: 16, cursor: "pointer", color: "var(--muted)" }}
              >
                ✕
              </button>
            </div>
            <div style={{ padding: "10px 18px", overflowY: "auto", display: "flex", flexDirection: "column", gap: 12 }}>
              {loadingLikers ? (
                <div style={{ textAlign: "center", padding: "20px 0", color: "var(--muted)", fontSize: 13 }}>
                  Loading likers…
                </div>
              ) : likersList.length === 0 ? (
                <div style={{ textAlign: "center", padding: "20px 0", color: "var(--muted)", fontSize: 13 }}>
                  No likes yet.
                </div>
              ) : (
                likersList.map((liker) => (
                  <Link
                    key={liker.id || liker._id}
                    to={`/profile/${liker.username}`}
                    onClick={() => setShowLikersModal(false)}
                    style={{ display: "flex", alignItems: "center", gap: 12, textDecoration: "none", color: "inherit" }}
                  >
                    <Avatar user={liker} size={40} />
                    <div style={{ display: "flex", flexDirection: "column" }}>
                      <strong style={{ fontSize: 14 }}>{liker.username}</strong>
                      <span style={{ fontSize: 12, color: "var(--muted)" }}>{liker.name}</span>
                    </div>
                  </Link>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
