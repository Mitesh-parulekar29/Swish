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
    </article>
  );
}
