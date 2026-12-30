import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../features/auth/authContext";
import {
  listConversations,
  listMessages,
  sendImageMessage,
  sendTextMessage,
  markConversationRead,
  getConversationHeader,
  deleteConversation,
  editMessage,
  deleteMessage,
} from "../features/messages/messagesApi";
import { connectSocket } from "../features/messages/socketService";
import { resolveMediaUrl } from "../utils/mediaUrl";
import Avatar from "../components/Avatar";
import SocialIcon from "../components/SocialIcon";
import { ConfirmDialog } from "../components/Overlays";
import "./Messages.css";

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_TEXT = 2000;
const INBOX_POLL_MS = 15000;
const THREAD_POLL_MS = 8000;
const LIVE_EVENTS = ["message:new", "message:updated", "message:deleted"];

function formatTime(value) {
  if (!value) return "";
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

function ConversationList({ conversations, activeId, loading, error, onRetry, onRequestDelete }) {
  const [openMenuId, setOpenMenuId] = useState("");
  const menuRef = useRef(null);
  useEffect(() => {
    if (!openMenuId) return undefined;
    const closeOutside = (event) => { if (!menuRef.current?.contains(event.target)) setOpenMenuId(""); };
    const closeEscape = (event) => { if (event.key === "Escape") setOpenMenuId(""); };
    document.addEventListener("mousedown", closeOutside);
    document.addEventListener("touchstart", closeOutside);
    document.addEventListener("keydown", closeEscape);
    return () => { document.removeEventListener("mousedown", closeOutside); document.removeEventListener("touchstart", closeOutside); document.removeEventListener("keydown", closeEscape); };
  }, [openMenuId]);
  if (loading && conversations.length === 0) {
    return <p className="msg-status" role="status">Loading conversations…</p>;
  }
  if (error) {
    return (
      <div className="msg-status">
        <p className="form-error">{error}</p>
        <button type="button" className="secondary-button" onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  }
  if (conversations.length === 0) {
    return (
      <div className="msg-status">
        <p>No conversations yet.</p>
        <p className="msg-hint">
          Open a profile and tap <b>Message</b> to start a chat.
        </p>
      </div>
    );
  }
  return (
    <ul className="msg-list" aria-label="Conversations">
      {conversations.map((c) => {
        const isActive = activeId === c.id;
        return (
        <li key={c.id} className={`msg-list-row ${isActive ? "active" : ""}`}>
          <Link
            to={`/messages/${c.id}`}
            className={`msg-item ${isActive ? "active" : ""} ${c.unreadCount > 0 ? "unread" : ""}`}
            aria-current={isActive ? "page" : undefined}
          >
            <Avatar user={c.otherUser} size={44} />
            <div className="msg-item-body">
              <div className="msg-item-top">
                <div className="msg-item-name">
                  <strong>{c.otherUser.name || c.otherUser.username}</strong>
                  <span>@{c.otherUser.username}</span>
                </div>
                <span>{formatTime(c.lastMessageAt)}</span>
              </div>
              <div className="msg-item-bottom">
                <span className="msg-preview">
                  {c.lastMessageFromMe ? "You: " : ""}
                  {c.lastMessagePreview || "Say hello 👋"}
                </span>
                {c.unreadCount > 0 && (
                  <span className="msg-unread-badge" aria-label={`${c.unreadCount} unread`}>
                    {c.unreadCount > 99 ? "99+" : c.unreadCount}
                  </span>
                )}
              </div>
            </div>
          </Link>
          <div className="conversation-menu-wrap" ref={openMenuId === c.id ? menuRef : null}>
            <button type="button" className="conversation-menu-trigger" aria-label={`Conversation options for @${c.otherUser.username}`} aria-haspopup="menu" aria-expanded={openMenuId === c.id} onClick={() => setOpenMenuId((current) => current === c.id ? "" : c.id)}><SocialIcon name="more" size={19} /></button>
            {openMenuId === c.id && <div className="conversation-menu" role="menu"><button type="button" role="menuitem" className="danger-text" onClick={() => { setOpenMenuId(""); onRequestDelete?.(c); }}>Delete conversation</button></div>}
          </div>
        </li>
        );
      })}
    </ul>
  );
}

function Thread({ conversationId, token, onMarkedRead, onRemoved, onChanged, logout }) {
  const [messages, setMessages] = useState([]);
  const [otherUser, setOtherUser] = useState(null);
  const [otherLastReadAt, setOtherLastReadAt] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState(0);
  const [sendError, setSendError] = useState("");
  const [lightbox, setLightbox] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const fileInputRef = useRef(null);
  const listRef = useRef(null);
  const sendingRef = useRef(false);
  const [editingId, setEditingId] = useState("");
  const [editText, setEditText] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null); // { message, scope: "me" | "everyone" }
  const [openMessageMenuId, setOpenMessageMenuId] = useState("");
  const messageMenuRef = useRef(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [confirmDeleteChat, setConfirmDeleteChat] = useState(false);
  const [deleteChatBusy, setDeleteChatBusy] = useState(false);
  // The header is fetched on its own so it shows even while the messages are still loading.
  const [headerState, setHeaderState] = useState({ id: "", user: null });

  useEffect(() => {
    if (!openMessageMenuId) return undefined;
    const onPointerDown = (event) => {
      if (!messageMenuRef.current?.contains(event.target)) setOpenMessageMenuId("");
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setOpenMessageMenuId("");
        messageMenuRef.current?.querySelector(".msg-menu-trigger")?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMessageMenuId]);

  const handleAuthError = useCallback(
    (err) => {
      if (err?.status === 401) {
        logout();
        return true;
      }
      return false;
    },
    [logout]
  );

  useEffect(() => {
    if (!token || !conversationId) return undefined;
    let active = true;
    getConversationHeader(token, conversationId)
      .then((res) => {
        if (active) setHeaderState({ id: conversationId, user: res.data.otherUser });
      })
      .catch((err) => {
        if (active && err?.status === 401) logout();
      });
    return () => {
      active = false;
    };
  }, [token, conversationId, reloadKey, logout]);

  // Initial load + periodic sync for the open thread.
  useEffect(() => {
    if (!token || !conversationId) return undefined;
    let active = true;

    const load = async (silent) => {
      try {
        const res = await listMessages(token, conversationId);
        if (!active) return;
        setMessages(res.data.messages);
        setHasMore(Boolean(res.data.hasMore));
        setOtherUser(res.data.otherUser);
        setOtherLastReadAt(res.data.otherLastReadAt || null);
        setLoadError("");
        // Opening the thread marks it read on the server; refresh the inbox badges.
        onMarkedRead?.(conversationId);
      } catch (err) {
        if (!active || handleAuthError(err)) return;
        if (!silent) setLoadError(err.status === 404 ? "This conversation is no longer available." : err.message || "Failed to load messages.");
      } finally {
        if (active) setLoading(false);
      }
    };

    load(false);
    const timer = setInterval(() => load(true), THREAD_POLL_MS);

    // Live updates: the server only sends ids, we re-fetch through the authorised REST endpoint.
    const socket = connectSocket(token);
    const onLive = (payload) => {
      if (payload?.conversationId === conversationId) load(true);
    };
    LIVE_EVENTS.forEach((event) => socket?.on(event, onLive));

    return () => {
      active = false;
      clearInterval(timer);
      LIVE_EVENTS.forEach((event) => socket?.off(event, onLive));
    };
  }, [token, conversationId, reloadKey, handleAuthError, onMarkedRead]);

  const scrollToLatest = useCallback(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(scrollToLatest);
    return () => cancelAnimationFrame(frame);
  }, [messages.length, scrollToLatest]);

  // Revoke object URLs to avoid leaking memory.
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const clearAttachment = () => {
    setFile(null);
    setPreviewUrl("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleFileChange = (e) => {
    const selected = e.target.files?.[0];
    e.target.value = "";
    if (!selected) return;
    if (!ALLOWED_IMAGE_TYPES.has(selected.type)) {
      setSendError("Please choose a JPEG, PNG, or WebP image.");
      return;
    }
    if (selected.size > MAX_IMAGE_BYTES) {
      setSendError("Images must be 5 MB or smaller.");
      return;
    }
    setSendError("");
    setPreviewUrl(URL.createObjectURL(selected));
    setFile(selected);
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (sendingRef.current) return;
    const trimmed = text.trim();
    if (!trimmed && !file) {
      setSendError("Write a message or attach an image.");
      return;
    }
    if (trimmed.length > MAX_TEXT) {
      setSendError(`Messages must be ${MAX_TEXT} characters or fewer.`);
      return;
    }

    sendingRef.current = true;
    setSending(true);
    setSendError("");
    setProgress(0);
    try {
      const res = file
        ? await sendImageMessage(token, conversationId, { text: trimmed, file }, { onProgress: setProgress })
        : await sendTextMessage(token, conversationId, trimmed);
      setMessages((prev) => [...prev, res.data.message]);
      setText("");
      clearAttachment();
    } catch (err) {
      if (!handleAuthError(err)) {
        setSendError(err.message || "Message failed to send. Please try again.");
      }
    } finally {
      sendingRef.current = false;
      setSending(false);
      setProgress(0);
    }
  };

  const confirmDeleteThread = async () => {
    if (deleteChatBusy) return;
    setDeleteChatBusy(true);
    try {
      await deleteConversation(token, conversationId);
      setConfirmDeleteChat(false);
      onRemoved?.(conversationId);
    } catch (err) {
      setConfirmDeleteChat(false);
      if (!handleAuthError(err)) setSendError(err.message || "Could not delete this chat.");
    } finally {
      setDeleteChatBusy(false);
    }
  };

  const startEdit = (m) => {
    setEditingId(m.id);
    setEditText(m.text || "");
    setEditError("");
  };

  const cancelEdit = () => {
    setEditingId("");
    setEditError("");
  };

  const saveEdit = async () => {
    if (editBusy) return;
    const trimmed = editText.trim();
    const target = messages.find((m) => m.id === editingId);
    if (!trimmed && !target?.attachment) {
      setEditError("Message cannot be empty.");
      return;
    }
    if (trimmed.length > MAX_TEXT) {
      setEditError(`Messages must be ${MAX_TEXT} characters or fewer.`);
      return;
    }
    setEditBusy(true);
    setEditError("");
    try {
      const res = await editMessage(token, editingId, trimmed);
      setMessages((prev) => prev.map((m) => (m.id === editingId ? res.data.message : m)));
      setEditingId("");
      onChanged?.();
    } catch (err) {
      if (!handleAuthError(err)) setEditError(err.message || "Could not save your edit.");
    } finally {
      setEditBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete || deleteBusy) return;
    setDeleteBusy(true);
    const { message, scope } = pendingDelete;
    try {
      await deleteMessage(token, message.id, scope);
      setMessages((prev) => prev.filter((m) => m.id !== message.id));
      setPendingDelete(null);
      onChanged?.();
    } catch (err) {
      setPendingDelete(null);
      if (!handleAuthError(err)) setSendError(err.message || "Could not delete this message.");
    } finally {
      setDeleteBusy(false);
    }
  };

  // Header data is tied to the conversation it was fetched for, so switching threads never shows a stale name.
  const headerUser = headerState.id === conversationId ? headerState.user : null;
  const displayUser = headerUser || otherUser;
  const threadHeader = (
    <header className="msg-thread-header">
      {displayUser ? (
        <Link to={`/profile/${displayUser.username}`} className="msg-thread-user">
          <Avatar user={displayUser} size={36} />
          <span className="msg-thread-user-text">
            <strong>{displayUser.name || displayUser.username}</strong>
            <span>@{displayUser.username}</span>
          </span>
        </Link>
      ) : (
        <span className="msg-thread-user-text" aria-live="polite">
          <strong>Loading conversation…</strong>
        </span>
      )}
      <button
        type="button"
        className="secondary-button msg-hide"
        onClick={() => setConfirmDeleteChat(true)}
        disabled={!displayUser}
      >
        Delete chat
      </button>
    </header>
  );

  if (loading && messages.length === 0) {
    return (
      <div className="msg-thread">
        {threadHeader}
        <div className="msg-thread-status" role="status">Loading messages…</div>
      </div>
    );
  }
  if (loadError && messages.length === 0) {
    return (
      <div className="msg-thread">
        {threadHeader}
        <div className="msg-thread-status">
          <p className="form-error">{loadError}</p>
          <button type="button" className="secondary-button" onClick={() => setReloadKey((k) => k + 1)}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  // Read receipt: last message I sent that the other user has read.
  const lastReadMine = (() => {
    if (!otherLastReadAt) return null;
    const readTime = new Date(otherLastReadAt).getTime();
    const mine = messages.filter((m) => m.isMine && new Date(m.createdAt).getTime() <= readTime);
    return mine.length ? mine[mine.length - 1].id : null;
  })();

  return (
    <div className="msg-thread">
      {threadHeader}

      <div className="msg-scroll" ref={listRef} aria-live="polite">
        {hasMore && <p className="msg-hint center">Earlier messages are not shown yet.</p>}
        {messages.length === 0 && <p className="msg-hint center">No messages yet. Say hello!</p>}
        {messages.map((m) => {
          const imageUrl = m.attachment?.url ? resolveMediaUrl(m.attachment.url) : "";
          return (
            <div key={m.id} className={`msg-bubble-row ${m.isMine ? "mine" : "theirs"} ${imageUrl ? "has-image" : ""}`}>
              <div className={`msg-bubble ${m.isMine ? "mine" : "theirs"} ${imageUrl ? "has-image" : ""}`}>
                {imageUrl && (
                  <div className="msg-image-wrap">
                    <button type="button" className="msg-image-button" onClick={() => setLightbox(imageUrl)} aria-label="Open image larger">
                      <img src={imageUrl} alt="Shared attachment" loading="lazy" decoding="async" onLoad={() => {
                        if (m.id === messages[messages.length - 1]?.id) scrollToLatest();
                      }} />
                    </button>
                    <span className="msg-image-meta">
                      {formatTime(m.createdAt)}
                      {m.editedAt && <span className="edited-label">Â· Edited</span>}
                      {m.isMine && m.id === lastReadMine && <span className="msg-image-seen" aria-label="Seen">{"\u2713\u2713"}</span>}
                    </span>
                  </div>
                )}
                {editingId === m.id ? (
                  <div className="msg-edit-box">
                    <textarea
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      maxLength={MAX_TEXT}
                      aria-label="Edit message"
                      disabled={editBusy}
                    />
                    {editError && <p className="form-error">{editError}</p>}
                    <div className="button-row">
                      <button type="button" className="primary-button" onClick={saveEdit} disabled={editBusy}>
                        {editBusy ? "Saving…" : "Save"}
                      </button>
                      <button type="button" className="secondary-button" onClick={cancelEdit} disabled={editBusy}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {m.text && <p className={imageUrl ? "msg-image-caption" : undefined}>{m.text}</p>}
                    <span className="msg-time">
                      {formatTime(m.createdAt)}
                      {m.editedAt && <span className="edited-label">· Edited</span>}
                    </span>
                    <div className={`msg-menu-wrap ${m.isMine ? "mine" : "theirs"}`} ref={openMessageMenuId === m.id ? messageMenuRef : null}>
                      <button
                        type="button"
                        className="msg-menu-trigger"
                        aria-label={`Message actions${m.text ? ` for ${m.text.slice(0, 40)}` : ""}`}
                        aria-haspopup="menu"
                        aria-expanded={openMessageMenuId === m.id}
                        onClick={() => setOpenMessageMenuId((current) => current === m.id ? "" : m.id)}
                      >
                        <SocialIcon name="more" size={18} />
                      </button>
                      {openMessageMenuId === m.id && (
                        <div className="msg-menu" role="menu" aria-label="Message actions">
                          {m.isMine && <button type="button" role="menuitem" onClick={() => { setOpenMessageMenuId(""); startEdit(m); }}>Edit</button>}
                          <button type="button" role="menuitem" onClick={() => { setOpenMessageMenuId(""); setPendingDelete({ message: m, scope: "me" }); }}>Delete for me</button>
                          {m.isMine && <button type="button" role="menuitem" onClick={() => { setOpenMessageMenuId(""); setPendingDelete({ message: m, scope: "everyone" }); }}>Delete for everyone</button>}
                        </div>
                      )}
                    </div>
                    <div className="msg-bubble-actions">
                      {m.isMine && (
                        <button type="button" onClick={() => startEdit(m)} aria-label="Edit message">
                          Edit
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPendingDelete({ message: m, scope: "me" })}
                        aria-label="Delete message for me"
                      >
                        Delete for me
                      </button>
                      {m.isMine && (
                        <button
                          type="button"
                          onClick={() => setPendingDelete({ message: m, scope: "everyone" })}
                          aria-label="Delete message for everyone"
                        >
                          Delete for everyone
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
              {m.isMine && m.id === lastReadMine && <span className="msg-read">Seen</span>}
            </div>
          );
        })}
      </div>

      {previewUrl && (
        <div className="msg-attachment-preview">
          <img src={previewUrl} alt="Selected attachment preview" />
          <div>
            <strong>{file?.name}</strong>
            <span>{file ? `${(file.size / 1024 / 1024).toFixed(2)} MB` : ""}</span>
          </div>
          <button type="button" className="secondary-button" onClick={clearAttachment} disabled={sending}>
            Remove
          </button>
        </div>
      )}

      {sending && file && (
        <div className="msg-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
          <span style={{ width: `${progress}%` }} />
        </div>
      )}

      {sendError && <p className="form-error msg-error">{sendError}</p>}

      <form className="msg-composer" onSubmit={handleSend}>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          hidden
          id="dm-image-input"
          disabled={sending}
        />
        <label htmlFor="dm-image-input" className={`msg-attach ${sending ? "disabled" : ""}`} aria-label="Attach image">
          <SocialIcon name="plus" size={18} />
        </label>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Message…"
          maxLength={MAX_TEXT + 50}
          rows={1}
          disabled={sending}
          aria-label="Message text"
        />
        <button type="submit" className="primary-button" disabled={sending || (!text.trim() && !file)}>
          {sending ? (file ? `${progress}%` : "Sending…") : "Send"}
        </button>
      </form>

      {pendingDelete && (
        <ConfirmDialog
          title={pendingDelete.scope === "everyone" ? "Delete for everyone?" : "Delete for you?"}
          message={
            pendingDelete.scope === "everyone"
              ? "This message will be permanently deleted for both you and the other person. This cannot be undone."
              : "This message will be removed from your chat only. The other person will still see it."
          }
          confirmLabel="Delete"
          danger
          busy={deleteBusy}
          onConfirm={confirmDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}

      {confirmDeleteChat && displayUser && (
        <ConfirmDialog
          title="Delete chat?"
          message={`Your messages with @${displayUser.username} will be permanently deleted from your account. They keep their copy. If they message you again, you will only see messages sent after this deletion.`}
          confirmLabel="Delete chat"
          danger
          busy={deleteChatBusy}
          onConfirm={confirmDeleteThread}
          onCancel={() => setConfirmDeleteChat(false)}
        />
      )}

      {lightbox && (
        <div className="msg-lightbox" role="dialog" aria-modal="true" aria-label="Image preview" onClick={() => setLightbox("")}>
          <img src={lightbox} alt="Attachment enlarged" />
        </div>
      )}
    </div>
  );
}

export default function Messages() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const { token, user, logout } = useAuth();
  const [conversations, setConversations] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState("");
  const [listReload, setListReload] = useState(0);
  const [pendingRemove, setPendingRemove] = useState(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState("");

  const refreshList = useCallback(async () => {
    if (!token) return;
    try {
      const res = await listConversations(token);
      setConversations(res.data.conversations);
      setListError("");
      window.dispatchEvent(new Event("swish:messages-updated"));
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setListError(err.message || "Failed to load conversations.");
    } finally {
      setLoadingList(false);
    }
  }, [token, logout]);

  useEffect(() => {
    let active = true;
    const tick = () => {
      if (!active) return;
      refreshList();
    };
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, INBOX_POLL_MS);

    // Refresh the inbox the moment a message arrives, edits or is deleted.
    const socket = connectSocket(token);
    LIVE_EVENTS.forEach((event) => socket?.on(event, tick));

    return () => {
      active = false;
      clearTimeout(first);
      clearInterval(timer);
      LIVE_EVENTS.forEach((event) => socket?.off(event, tick));
    };
  }, [refreshList, listReload, token]);

  const handleMarkedRead = useCallback(
    async (id) => {
      try {
        await markConversationRead(token, id);
        setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, unreadCount: 0 } : c)));
        window.dispatchEvent(new Event("swish:messages-updated"));
      } catch {
        // Non-critical; the next poll will reconcile the badge.
      }
    },
    [token]
  );

  const handleRemoved = useCallback(
    (id) => {
      setConversations((prev) => prev.filter((c) => c.id !== id));
      navigate("/messages", { replace: true });
    },
    [navigate]
  );

  const confirmRemoveConversation = async () => {
    if (!pendingRemove || removeBusy) return;
    setRemoveBusy(true);
    setRemoveError("");
    try {
      await deleteConversation(token, pendingRemove.id);
      setConversations((prev) => prev.filter((c) => c.id !== pendingRemove.id));
      if (conversationId === pendingRemove.id) navigate("/messages", { replace: true });
      setPendingRemove(null);
    } catch (err) {
      setPendingRemove(null);
      if (err?.status === 401) return logout();
      setRemoveError(err.message || "Could not delete this conversation.");
    } finally {
      setRemoveBusy(false);
    }
  };

  return (
    <section className="messages-page" aria-labelledby="messages-title">
      <aside className={`messages-sidebar ${conversationId ? "hide-on-mobile" : ""}`}>
        <header className="messages-sidebar-header">
          <h1 id="messages-title">Messages</h1>
          {user?.username && <span className="msg-hint">@{user.username}</span>}
        </header>
        <ConversationList
          conversations={conversations}
          activeId={conversationId}
          loading={loadingList}
          error={listError}
          onRetry={() => {
            setLoadingList(true);
            setListError("");
            setListReload((n) => n + 1);
          }}
          onRequestDelete={setPendingRemove}
        />
        {removeError && <p className="form-error msg-error">{removeError}</p>}
      </aside>

      <main className={`messages-main ${conversationId ? "" : "hide-on-mobile"}`}>
        {conversationId ? (
          <Thread
            key={conversationId}
            conversationId={conversationId}
            token={token}
            onMarkedRead={handleMarkedRead}
            onRemoved={handleRemoved}
            onChanged={refreshList}
            logout={logout}
          />
        ) : (
          <div className="msg-empty">
            <div className="large-empty-icon">
              <SocialIcon name="message" size={40} />
            </div>
            <h2>Your messages</h2>
            <p>Select a conversation to start chatting.</p>
          </div>
        )}
      </main>
      {pendingRemove && (
        <ConfirmDialog
          title="Delete chat?"
          message={`Your messages with @${pendingRemove.otherUser.username} will be permanently deleted from your account. They keep their copy. If they message you again, you will only see messages sent after this deletion.`}
          confirmLabel="Delete chat"
          danger
          busy={removeBusy}
          onConfirm={confirmRemoveConversation}
          onCancel={() => setPendingRemove(null)}
        />
      )}
    </section>
  );
}
