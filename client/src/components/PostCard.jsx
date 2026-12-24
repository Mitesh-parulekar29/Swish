import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Avatar from "./Avatar";
import SocialIcon from "./SocialIcon";
import UserListModal from "./UserListModal";
import { Modal, ConfirmDialog } from "./Overlays";
import { resolveMediaUrl } from "../utils/mediaUrl";
import {
  addComment,
  deleteComment,
  deletePost,
  getPostLikes,
  reportPost,
  toggleLike,
  updatePostCaption,
} from "../features/posts/postsApi";
import { useAuth } from "../features/auth/authContext";

const REPORT_REASONS = [
  ["spam", "Spam"],
  ["harassment", "Harassment"],
  ["inappropriate_content", "Inappropriate content"],
  ["misinformation", "Misinformation"],
  ["hate_speech", "Hate speech"],
  ["other", "Other"],
];

const CAPTION_MAX = 2200;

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

export default function PostCard({ post, onChange, showComments = false, captionFirst = false }) {
  const { token, user, logout } = useAuth();
  const location = useLocation();
  const [liked, setLiked] = useState(Boolean(post.isLiked));
  const [likes, setLikes] = useState(post.likesCount || 0);
  const [caption, setCaption] = useState(post.caption || "");
  const [comment, setComment] = useState("");
  const commentInputRef = useRef(null);
  const [comments, setComments] = useState(() => (Array.isArray(post.comments) ? post.comments : []));
  const [commentsCount, setCommentsCount] = useState(post.commentsCount || 0);
  const [likeBusy, setLikeBusy] = useState(false);
  const [commentBusy, setCommentBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  // Three-dot menu and the dialogs it opens.
  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editText, setEditText] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState("");
  const [confirmDeletePost, setConfirmDeletePost] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [commentToDelete, setCommentToDelete] = useState(null);
  const [commentDeleteBusy, setCommentDeleteBusy] = useState(false);
  const [likesOpen, setLikesOpen] = useState(false);
  const menuRef = useRef(null);

  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("spam");
  const [reportDescription, setReportDescription] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportSuccess, setReportSuccess] = useState("");

  const likeRef = useRef(false);
  const commentRef = useRef(false);
  const reportRef = useRef(false);
  const deleteRef = useRef(false);

  const isOwnPost = user?.username === post.user?.username;
  const isAdmin = user?.role === "admin";

  // Close the floating menu on outside click or Escape.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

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
      if (err?.status === 401) return logout();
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
      if (err?.status === 401) return logout();
      setActionError(err.message || "Failed to add comment.");
    } finally {
      commentRef.current = false;
      setCommentBusy(false);
    }
  };

  const confirmCommentDelete = async () => {
    if (!commentToDelete || commentDeleteBusy) return;
    setCommentDeleteBusy(true);
    setActionError("");
    try {
      const result = await deleteComment(token, post.id, commentToDelete.id);
      setComments((prev) => prev.filter((c) => c.id !== commentToDelete.id));
      setCommentsCount(result.data.commentsCount);
      setCommentToDelete(null);
    } catch (err) {
      if (err?.status === 401) return logout();
      setCommentToDelete(null);
      setActionError(err.message || "Failed to delete comment.");
    } finally {
      setCommentDeleteBusy(false);
    }
  };

  const openEdit = () => {
    setMenuOpen(false);
    setEditText(caption);
    setEditError("");
    setEditOpen(true);
  };

  const saveCaption = async (e) => {
    e.preventDefault();
    if (editBusy) return;
    const trimmed = editText.trim();
    if (trimmed.length > CAPTION_MAX) {
      setEditError(`Caption must be ${CAPTION_MAX} characters or fewer.`);
      return;
    }
    if (!trimmed && !post.image) {
      setEditError("A post needs a caption or an image.");
      return;
    }
    setEditBusy(true);
    setEditError("");
    try {
      const result = await updatePostCaption(token, post.id, trimmed);
      setCaption(result.data.post.caption);
      setEditOpen(false);
    } catch (err) {
      if (err?.status === 401) return logout();
      setEditError(err.message || "Failed to save caption.");
    } finally {
      setEditBusy(false);
    }
  };

  const confirmRemovePost = async () => {
    if (deleteRef.current) return;
    deleteRef.current = true;
    setDeleteBusy(true);
    setActionError("");
    try {
      await deletePost(token, post.id);
      setConfirmDeletePost(false);
      onChange?.(post.id);
    } catch (err) {
      if (err?.status === 401) return logout();
      setConfirmDeletePost(false);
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
      if (err?.status === 401) return logout();
      setActionError(err.message || "Failed to submit report.");
    } finally {
      reportRef.current = false;
      setReportBusy(false);
    }
  };

  const canDeleteComment = (item) =>
    Boolean(item.user) && (item.user.id === user?.id || isOwnPost || isAdmin);

  const postCaption = caption ? (
    <p className="post-caption">
      <strong>{post.user.username}</strong> {caption}
    </p>
  ) : null;

  const focusCommentInput = () => commentInputRef.current?.focus();

  return (
    <article className={`post-card${showComments && post.image ? " post-card-detail" : ""}`}>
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
            <div className="post-menu-wrap" ref={menuRef}>
              <button
                type="button"
                className="post-menu-trigger"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="Post options"
                title="Post options"
                onClick={() => setMenuOpen((open) => !open)}
              >
                •••
              </button>
              {menuOpen && (
                <div className="post-menu" role="menu">
                  <button type="button" role="menuitem" onClick={openEdit}>
                    Edit caption
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="danger-text"
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirmDeletePost(true);
                    }}
                  >
                    Delete post
                  </button>
                </div>
              )}
            </div>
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
            <select value={reportReason} onChange={(e) => setReportReason(e.target.value)} disabled={reportBusy}>
              {REPORT_REASONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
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
            <button type="button" className="secondary-button" disabled={reportBusy} onClick={() => setReportOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className={`post-content${showComments && post.image ? " post-content-expanded" : ""}`}>
      {captionFirst && postCaption}

      {post.image && (
        <img
          className="post-image"
          src={resolveMediaUrl(post.image)}
          alt={caption || `Post by @${post.user?.username || "campus member"}`}
          loading={showComments ? "eager" : "lazy"}
          decoding="async"
          onDoubleClick={like}
        />
      )}

      <div className="post-actions">
        <button className={`icon-button ${liked ? "liked" : ""}`} onClick={like} disabled={likeBusy} aria-label={liked ? "Unlike" : "Like"}>
          <SocialIcon name="heart" />
        </button>
        {post.image ? (
          <Link
            to={`/post/${post.id}`}
            state={{ backgroundLocation: location }}
            className="icon-button"
            aria-label="Open comments"
          >
            <SocialIcon name="message" />
          </Link>
        ) : (
          <button type="button" className="icon-button" onClick={focusCommentInput} aria-label="Write a comment">
            <SocialIcon name="message" />
          </button>
        )}
        <span className="action-spacer" />
        <span className="post-time">{timeAgo(post.createdAt)}</span>
      </div>

      <div className="post-meta">
        {likes > 0 ? (
          <button type="button" className="likes-link" onClick={() => setLikesOpen(true)} aria-label={`View ${likes} ${likes === 1 ? "like" : "likes"}`}>
            {likes} {likes === 1 ? "like" : "likes"}
          </button>
        ) : (
          <strong>0 likes</strong>
        )}
      </div>
      {!captionFirst && postCaption}
      {!showComments && commentsCount > 0 && (
        post.image ? (
          <Link to={`/post/${post.id}`} state={{ backgroundLocation: location }} className="comments-link">
            View all {commentsCount} {commentsCount === 1 ? "comment" : "comments"}
          </Link>
        ) : (
          <button type="button" className="comments-link" onClick={focusCommentInput}>
            View all {commentsCount} {commentsCount === 1 ? "comment" : "comments"}
          </button>
        )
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
                  {canDeleteComment(item) && (
                    <button
                      type="button"
                      className="comment-delete-button"
                      onClick={() => setCommentToDelete(item)}
                      aria-label={`Delete comment by ${item.user?.username || "user"}`}
                    >
                      Delete
                    </button>
                  )}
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
          ref={commentInputRef}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Add a comment…"
          maxLength={1000}
          disabled={commentBusy}
          aria-label="Add a comment"
        />
        <button type="submit" className="comment-submit-button" disabled={commentBusy || !comment.trim()}>
          {commentBusy ? "Posting…" : "Post"}
        </button>
      </form>

      </div>

      {editOpen && (
        <Modal title="Edit caption" onClose={() => !editBusy && setEditOpen(false)} size="md">
          <form className="overlay-body" onSubmit={saveCaption}>
            <textarea
              className="overlay-textarea"
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              maxLength={CAPTION_MAX}
              aria-label="Caption"
              disabled={editBusy}
              autoFocus
            />
            <p className="overlay-counter">
              {editText.length}/{CAPTION_MAX}
            </p>
            {editError && <p className="form-error" role="alert">{editError}</p>}
            <div className="button-row overlay-actions">
              <button type="button" className="secondary-button" onClick={() => setEditOpen(false)} disabled={editBusy}>
                Cancel
              </button>
              <button type="submit" className="primary-button" disabled={editBusy}>
                {editBusy ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirmDeletePost && (
        <ConfirmDialog
          title="Delete post?"
          message="This post and its comments will be permanently removed. This cannot be undone."
          confirmLabel="Delete"
          danger
          busy={deleteBusy}
          onConfirm={confirmRemovePost}
          onCancel={() => setConfirmDeletePost(false)}
        />
      )}

      {commentToDelete && (
        <ConfirmDialog
          title="Delete comment?"
          message="This comment will be removed for everyone. This cannot be undone."
          confirmLabel="Delete"
          danger
          busy={commentDeleteBusy}
          onConfirm={confirmCommentDelete}
          onCancel={() => setCommentToDelete(null)}
        />
      )}

      {likesOpen && (
        <UserListModal
          title="Likes"
          emptyText="No likes yet."
          loadUsers={() => getPostLikes(token, post.id)}
          onClose={() => setLikesOpen(false)}
        />
      )}
    </article>
  );
}
