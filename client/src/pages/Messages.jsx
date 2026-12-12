
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../features/auth/AuthContext";
import { searchUsers } from "../features/auth/usersApi";
import { createPortal } from "react-dom";
import {
  getConversations,
  createConversation,
  getMessages,
  sendMessage,
  sendAttachment,
  editMessage,
  deleteMessage,
  markMessagesAsRead,
} from "../features/messages/messagesApi";
import {
  connectSocket,
  disconnectSocket,
} from "../features/messages/socketService";
import Avatar from "../components/Avatar";
import "./Messages.css";

const MEDIA_BASE_URL = "http://localhost:5000";

const getAttachmentUrl = (url) =>
  url?.startsWith("http") ? url : `${MEDIA_BASE_URL}${url || ""}`;

const getUserId = (user) => user?._id || user?.id;

const formatTime = (date) => {
  if (!date) return "";

  return new Date(date).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
};

export default function Messages() {
  const { user, token } = useAuth();

  const [conversations, setConversations] = useState([]);
  const [activeConversation, setActiveConversation] = useState(null);
  const [messages, setMessages] = useState([]);

  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [showSearch, setShowSearch] = useState(false);

  const [messageText, setMessageText] = useState("");
  const [typingUser, setTypingUser] = useState(false);
  const [loading, setLoading] = useState(true);
  const [chatLoading, setChatLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const [editingMessageId, setEditingMessageId] = useState(null);
  const [editDraft, setEditDraft] = useState("");
  const [openMessageMenu, setOpenMessageMenu] = useState(null);
  const [menuPosition, setMenuPosition] = useState(null);

  const [selectedFiles, setSelectedFiles] = useState([]);
  const [filePreviews, setFilePreviews] = useState([]);
  const [uploadProgress, setUploadProgress] = useState(false);

  const fileInputRef = useRef(null);

  const socketRef = useRef(null);
  const activeRef = useRef(null);
  const messagesEndRef = useRef(null);
  const chatMessagesRef = useRef(null);
  const shouldStickToBottomRef = useRef(true);
  const typingTimeoutRef = useRef(null);
  const typingIndicatorTimeoutRef = useRef(null);
  const messageInputRef = useRef(null);
  const typingSentRef = useRef(false);
  const searchInputRef = useRef(null);

const activeId = activeConversation?._id;

// Scroll the actual chat container.
const scrollChatToBottom = (behavior = "auto") => {
  const container = chatMessagesRef.current;

  if (!container) return;

  container.scrollTo({
    top: container.scrollHeight,
    behavior,
  });
};
  // Generate attachment previews.
  useEffect(() => {
    const previews = selectedFiles.map((file) =>
      URL.createObjectURL(file)
    );

    setFilePreviews(previews);

    return () => {
      previews.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [selectedFiles]);

  useEffect(() => {
    activeRef.current = activeConversation;
  }, [activeConversation]);

  // Scroll to the latest message when opening/loading a conversation.
 useEffect(() => {
  if (!activeId || chatLoading) return;

  requestAnimationFrame(() => {
    scrollChatToBottom("auto");
    shouldStickToBottomRef.current = true;
  });
}, [activeId, chatLoading]);

  // Smart scrolling for new messages.
 useEffect(() => {
  if (!shouldStickToBottomRef.current) return;

  requestAnimationFrame(() => {
    scrollChatToBottom("smooth");
  });
}, [messages, typingUser]);

  // Load conversations.
  const loadConversations = useCallback(async () => {
    try {
      const result = await getConversations(token);

      setConversations(result.data.conversations || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  // Socket.IO events.
  useEffect(() => {
    if (!token) return;

    const socket = connectSocket(token);

    if (!socket) return;

    socketRef.current = socket;

    // Receive new messages.
    const handleNewMessage = (message) => {
      const conversationId =
        message.conversation?._id || message.conversation;

      setConversations((previous) => {
        const existing = previous.find(
          (item) => item._id === conversationId
        );

        if (!existing) {
          loadConversations();
          return previous;
        }

        return previous.map((item) => {
          if (item._id !== conversationId) return item;

          return {
            ...item,
            lastMessage: message,
            lastMessageAt: message.createdAt,
            unreadCount:
              (message.receiver?._id || message.receiver) ===
              getUserId(user)
                ? (item.unreadCount || 0) + 1
                : item.unreadCount,
          };
        });
      });

      if (activeRef.current?._id === conversationId) {
        setMessages((previous) => {
          if (previous.some((item) => item._id === message._id)) {
            return previous;
          }

          return [...previous, message];
        });

        const receiverId =
          message.receiver?._id || message.receiver;

        if (receiverId === getUserId(user)) {
          markMessagesAsRead(token, conversationId).catch(
            (err) => console.error(err)
          );
        }
      }
    };

    // Receive read receipts.
    const handleRead = (data) => {
      setMessages((previous) =>
        previous.map((message) => {
          if (
            (message.sender?._id || message.sender) ===
              getUserId(user) &&
            (message.conversation?._id ||
              message.conversation) === data.conversationId
          ) {
            return {
              ...message,
              readAt: data.readAt,
            };
          }

          return message;
        })
      );
    };

    // Receive edited messages.
    const handleMessageUpdated = (updatedMessage) => {
      setMessages((previous) =>
        previous.map((item) =>
          item._id === updatedMessage._id
            ? updatedMessage
            : item
        )
      );

      setConversations((previous) =>
        previous.map((item) =>
          item._id ===
          (updatedMessage.conversation?._id ||
            updatedMessage.conversation)
            ? {
                ...item,
                lastMessage: updatedMessage,
                lastMessageAt: updatedMessage.createdAt,
              }
            : item
        )
      );
    };

   
    // Delete a message for me or everyone.
// Receive deleted messages from the server.
const handleMessageDeleted = (data) => {
  if (!data?.messageId) return;

  // Ignore events for a different conversation.
  if (
    data.conversationId !== activeRef.current?._id
  ) {
    return;
  }

  // Remove the message from this screen.
  setMessages((previous) =>
    previous.filter(
      (message) => message._id !== data.messageId
    )
  );

  setOpenMessageMenu(null);

  // Refresh the conversation preview.
  loadConversations();
};

    // Receive typing indicators.
    const handleTyping = (data) => {
      if (data.conversationId !== activeRef.current?._id) {
        return;
      }

      setTypingUser(data.isTyping);

      clearTimeout(typingIndicatorTimeoutRef.current);

      if (data.isTyping) {
        typingIndicatorTimeoutRef.current = setTimeout(() => {
          setTypingUser(false);
        }, 3000);
      }
    };

    // Global unread count event.
    const handleUnread = (data) => {
      window.dispatchEvent(
        new CustomEvent("swish:unread-count", {
          detail: data.unreadCount,
        })
      );
    };

    // Rejoin the active conversation after reconnecting.
    const handleReconnect = () => {
      const conversationId = activeRef.current?._id;

      if (conversationId) {
        socket.emit("conversation:join", {
          conversationId,
        });
      }
    };

    socket.on("connect", handleReconnect);
    socket.on("message:new", handleNewMessage);
    socket.on("message:updated", handleMessageUpdated);
    socket.on("message:deleted", handleMessageDeleted);
    socket.on("messages:read", handleRead);
    socket.on("typing:update", handleTyping);
    socket.on("unread:count", handleUnread);

    loadConversations();

    return () => {
      socket.off("message:new", handleNewMessage);
      socket.off("message:updated", handleMessageUpdated);
      socket.off("message:deleted", handleMessageDeleted);
      socket.off("messages:read", handleRead);
      socket.off("typing:update", handleTyping);
      socket.off("unread:count", handleUnread);
      socket.off("connect", handleReconnect);

      clearTimeout(typingTimeoutRef.current);
      clearTimeout(typingIndicatorTimeoutRef.current);

      socketRef.current = null;
    };
  }, [token, user, loadConversations]);

  // Load messages when a conversation is selected.
  useEffect(() => {
    if (!activeId || !token) return;

    let cancelled = false;

    const loadChat = async () => {
      setChatLoading(true);
      setError("");
      setMessages([]);
      setEditingMessageId(null);
      setEditDraft("");

      try {
        const result = await getMessages(token, activeId);

        if (cancelled) return;

        setMessages(result.data.messages || []);

        await markMessagesAsRead(token, activeId);

        if (cancelled) return;

        setConversations((previous) =>
          previous.map((item) =>
            item._id === activeId
              ? { ...item, unreadCount: 0 }
              : item
          )
        );
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
        }
      } finally {
        if (!cancelled) {
          setChatLoading(false);
        }
      }
    };

    const socket = socketRef.current;

    if (socket?.connected) {
      socket.emit(
        "conversation:join",
        { conversationId: activeId },
        (result) => {
          if (!result?.success) {
            setError(
              result?.message || "Unable to join conversation"
            );
          }
        }
      );
    }

    loadChat();

    return () => {
      cancelled = true;

      if (socket?.connected) {
        socket.emit("typing:stop", {
          conversationId: activeId,
        });

        socket.emit("conversation:leave", {
          conversationId: activeId,
        });
      }

      setTypingUser(false);
    };
  }, [activeId, token]);

  // Search users.
  useEffect(() => {
    if (!search.trim() || !token) {
      setSearchResults([]);
      return;
    }

    let cancelled = false;

    const timer = setTimeout(async () => {
      try {
        const result = await searchUsers(token, search.trim());

        if (!cancelled) {
          setSearchResults(result.data.users || []);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, token]);

  // Open an existing conversation.
  const openConversation = async (conversation) => {
    setError("");
    setShowSearch(false);
    setSearch("");
    shouldStickToBottomRef.current = true;
    setActiveConversation(conversation);
  };

  // Start a new conversation.
  const startConversation = async (recipient) => {
    try {
      setError("");

      const result = await createConversation(
        token,
        getUserId(recipient)
      );

      const conversation = result.data.conversation;

      const existing = conversations.find(
        (item) => item._id === conversation._id
      );

      if (existing) {
        setActiveConversation(existing);
      } else {
        await loadConversations();

        const otherUser = conversation.participants.find(
          (item) => getUserId(item) !== getUserId(user)
        );

        setActiveConversation({
          ...conversation,
          otherUser,
          unreadCount: 0,
        });
      }

      setShouldSearchClosed();
    } catch (err) {
      setError(err.message);
    }
  };

  const setShouldSearchClosed = () => {
    setShowSearch(false);
    setSearch("");
  };

  // Select up to five attachments.
  const handleFileSelect = (event) => {
    const incomingFiles = Array.from(event.target.files || []);

    if (!incomingFiles.length) return;

    const combinedFiles = [
      ...selectedFiles,
      ...incomingFiles,
    ];

    if (combinedFiles.length > 5) {
      setError("You can attach up to 5 files in one message.");
      event.target.value = "";
      return;
    }

    for (const file of incomingFiles) {
      const isImage = file.type.startsWith("image/");
      const isVideo = file.type.startsWith("video/");

      if (!isImage && !isVideo) {
        setError("Please select only images or videos.");
        event.target.value = "";
        return;
      }

      const maxSize = isImage
        ? 10 * 1024 * 1024
        : 50 * 1024 * 1024;

      if (file.size > maxSize) {
        setError(
          isImage
            ? `${file.name}: image size cannot exceed 10 MB.`
            : `${file.name}: video size cannot exceed 50 MB.`
        );

        event.target.value = "";
        return;
      }
    }

    setError("");
    setSelectedFiles(combinedFiles);
    event.target.value = "";
  };

  // Send selected attachments one by one.
  const handleSendAttachment = async () => {
    if (!selectedFiles.length || !activeId || uploadProgress) {
      return;
    }

    setUploadProgress(true);
    setError("");

    try {
      const sentMessages = [];

      for (
        let index = 0;
        index < selectedFiles.length;
        index += 1
      ) {
        const result = await sendAttachment(
          token,
          activeId,
          selectedFiles[index],
          index === 0 ? messageText : ""
        );

        sentMessages.push(result.data.message);
      }

      setMessages((previous) => {
        const existingIds = new Set(
          previous.map((item) => item._id)
        );

        return [
          ...previous,
          ...sentMessages.filter(
            (item) => !existingIds.has(item._id)
          ),
        ];
      });

      const lastSentMessage =
        sentMessages[sentMessages.length - 1];

      setConversations((previous) =>
        previous.map((item) =>
          item._id === activeId
            ? {
                ...item,
                lastMessage: lastSentMessage,
                lastMessageAt: lastSentMessage.createdAt,
              }
            : item
        )
      );

      setSelectedFiles([]);
      setMessageText("");
    } catch (err) {
      setError(err.message);
    } finally {
      setUploadProgress(false);
    }
  };

  // Send a text message.
  const handleSend = async (event) => {
    event.preventDefault();

    const content = messageText.trim();

    if (!content || !activeId || sending) return;

    setSending(true);
    setMessageText("");
    setError("");

    try {
      const result = await sendMessage(
        token,
        activeId,
        content
      );

      const newMessage = result.data.message;

      setMessages((previous) => {
        if (
          previous.some(
            (item) => item._id === newMessage._id
          )
        ) {
          return previous;
        }

        return [...previous, newMessage];
      });

      setConversations((previous) =>
        previous.map((item) =>
          item._id === activeId
            ? {
                ...item,
                lastMessage: newMessage,
                lastMessageAt: newMessage.createdAt,
              }
            : item
        )
      );

      if (typingSentRef.current) {
        socketRef.current?.emit("typing:stop", {
          conversationId: activeId,
        });

        typingSentRef.current = false;
      }
    } catch (err) {
      setMessageText(content);
      setError(err.message);
    } finally {
      setSending(false);
      messageInputRef.current?.focus();
    }
  };

  // Typing indicator.
  const handleTypingInput = (value) => {
    setMessageText(value);

    const socket = socketRef.current;

    if (!socket?.connected || !activeId) return;

    if (value.trim() && !typingSentRef.current) {
      socket.emit("typing:start", {
        conversationId: activeId,
      });

      typingSentRef.current = true;
    }

    clearTimeout(typingTimeoutRef.current);

    typingTimeoutRef.current = setTimeout(() => {
      if (typingSentRef.current) {
        socket.emit("typing:stop", {
          conversationId: activeId,
        });

        typingSentRef.current = false;
      }
    }, 1500);
  };

  // Start editing a message.
  const handleEditStart = (message) => {
    setEditingMessageId(message._id);
    setEditDraft(message.content || "");
  };

  // Cancel editing.
  const handleEditCancel = () => {
    setEditingMessageId(null);
    setEditDraft("");
  };

  // Save edited message.
  const handleEditSave = async (messageId) => {
    const content = editDraft.trim();

    if (!content || !activeId) return;

    try {
      const result = await editMessage(
        token,
        activeId,
        messageId,
        content
      );

      const updatedMessage = result.data.message;

      setMessages((previous) =>
        previous.map((item) =>
          item._id === messageId
            ? updatedMessage
            : item
        )
      );

      handleEditCancel();
    } catch (err) {
      setError(err.message);
    }
  };

  // Delete a message for me or everyone.
const handleDeleteMessage = async (message, deleteType) => {
  if (!activeId) return;

  const confirmation =
    deleteType === "everyone"
      ? "Delete this message for everyone?"
      : "Delete this message only for you?";

  if (!window.confirm(confirmation)) return;

  try {
    setError("");

    await deleteMessage(
      token,
      activeId,
      message._id,
      deleteType
    );

    // Remove immediately from the current user's screen.
    setMessages((previous) =>
      previous.filter(
        (item) => item._id !== message._id
      )
    );

    setOpenMessageMenu(null);

    if (editingMessageId === message._id) {
      handleEditCancel();
    }

    await loadConversations();
  } catch (err) {
    setError(err.message);
  }
};

  const currentUserId = getUserId(user);

  const selectedUser =
    activeConversation?.otherUser ||
    activeConversation?.participants?.find(
      (item) => getUserId(item) !== currentUserId
    );

  // Open the new-message search.
  const handleNewMessage = () => {
    setShowSearch(true);
    setSearch("");
    setSearchResults([]);

    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 0);
  };

  const toggleMessageMenu = (event, messageId) => {
  if (openMessageMenu === messageId) {
    setOpenMessageMenu(null);
    setMenuPosition(null);
    return;
  }

  const rect = event.currentTarget.getBoundingClientRect();

  const menuWidth = 180;
  const menuHeight = 130;
  const margin = 10;

  // Keep the menu inside the horizontal viewport.
  const left = Math.max(
    margin,
    Math.min(
      rect.right - menuWidth,
      window.innerWidth - menuWidth - margin
    )
  );

  // Open above the button if possible, otherwise below.
  const openAbove = rect.top >= menuHeight + margin;

  const top = openAbove
    ? rect.top - menuHeight - 8
    : Math.min(
        rect.bottom + 8,
        window.innerHeight - menuHeight - margin
      );

  setMenuPosition({ top, left });
  setOpenMessageMenu(messageId);
};

  return (
    <section className="messages-page">
      <div className="messages-layout">

        {/* LEFT SIDEBAR */}
        <aside
          className={`messages-sidebar ${
            activeId ? "mobile-hidden" : ""
          }`}
        >
          <div className="messages-sidebar-header">
            <h1>Messages</h1>

            <button
              className="new-message-button"
              title="New message"
              onClick={handleNewMessage}
            >
              +
            </button>
          </div>

          <div className="messages-search">
            <span>⌕</span>

            <input
              ref={searchInputRef}
              value={search}
              onFocus={() => setShowSearch(true)}
              onChange={(event) => {
                setSearch(event.target.value);
                setShowSearch(true);
              }}
              placeholder="Search users..."
            />
          </div>

          {showSearch ? (
            <div className="message-user-results">
              <h3>New message</h3>

              {!search.trim() ? (
                <p className="messages-muted">
                  Search for a username or name to start a conversation.
                </p>
              ) : searchResults.length === 0 ? (
                <p className="messages-muted">
                  No users found.
                </p>
              ) : (
                searchResults.map((person) => (
                  <button
                    key={getUserId(person)}
                    className="message-user-result"
                    onClick={() => startConversation(person)}
                  >
                    <Avatar user={person} size={43} />

                    <span>
                      <strong>{person.username}</strong>
                      <small>{person.name}</small>
                    </span>
                  </button>
                ))
              )}

              <button
                type="button"
                className="messages-cancel-search"
                onClick={() => {
                  setShowSearch(false);
                  setSearch("");
                  setSearchResults([]);
                }}
              >
                Cancel
              </button>
            </div>
          ) : (
            <>
              <div className="messages-section-title">
                <span>Messages</span>
                <small>
                  {conversations.length} conversations
                </small>
              </div>

              <div className="conversation-list">
                {loading ? (
                  <p className="messages-muted">
                    Loading conversations...
                  </p>
                ) : conversations.length === 0 ? (
                  <div className="messages-empty-list">
                    <p>No conversations yet.</p>
                    <small>
                      Search for someone to start messaging.
                    </small>
                  </div>
                ) : (
                  conversations.map((conversation) => {
                    const person =
                      conversation.otherUser ||
                      conversation.participants?.find(
                        (item) =>
                          getUserId(item) !== currentUserId
                      );

                    const lastMessage =
                      conversation.lastMessage;

                    return (
                      <button
                        key={conversation._id}
                        className={`conversation-item ${
                          activeId === conversation._id
                            ? "selected"
                            : ""
                        }`}
                        onClick={() =>
                          openConversation(conversation)
                        }
                      >
                        <Avatar user={person} size={48} />

                        <span className="conversation-info">
                          <strong>
                            {person?.username || person?.name}
                          </strong>

                          <small>
                            {lastMessage?.type === "image"
                              ? "Photo"
                              : lastMessage?.type === "video"
                              ? "Video"
                              : lastMessage?.content ||
                                "Start a conversation"}
                          </small>
                        </span>

                        <span className="conversation-meta">
                          <small>
                            {formatTime(
                              conversation.lastMessageAt
                            )}
                          </small>

                          {conversation.unreadCount > 0 && (
                            <span className="unread-dot">
                              {conversation.unreadCount}
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </>
          )}
        </aside>

        {/* RIGHT CHAT WINDOW */}
        <main
          className={`messages-chat ${
            !activeId ? "mobile-hidden" : ""
          }`}
        >
          {!activeConversation ? (
            <div className="messages-welcome">
              <div className="messages-welcome-icon">
                ✉
              </div>

              <h2>Your messages</h2>

              <p>
                Send a message to start a conversation.
              </p>

              <button
                className="messages-primary-button"
                onClick={() => setShowSearch(true)}
              >
                New message
              </button>
            </div>
          ) : (
            <>
              <header className="chat-header">
                <button
                  className="chat-back-button"
                  onClick={() => setActiveConversation(null)}
                  aria-label="Back to conversations"
                >
                  ←
                </button>

                <Avatar user={selectedUser} size={42} />

                <div>
                  <strong>
                    {selectedUser?.username ||
                      selectedUser?.name}
                  </strong>

                  <small>{selectedUser?.name}</small>
                </div>
              </header>

              <div
                className="chat-messages"
                ref={chatMessagesRef}
                onScroll={(event) => {
                  const element = event.currentTarget;

                  const distanceFromBottom =
                    element.scrollHeight -
                    element.scrollTop -
                    element.clientHeight;

                  shouldStickToBottomRef.current =
                    distanceFromBottom < 120;
                }}
              >
                {chatLoading ? (
                  <p className="messages-muted">
                    Loading messages...
                  </p>
                ) : messages.length === 0 ? (
                  <div className="chat-empty">
                    <Avatar user={selectedUser} size={72} />

                    <h3>{selectedUser?.name}</h3>

                    <p>
                      Start your conversation with this user.
                    </p>
                  </div>
                ) : (
                  messages.map((message) => {
                    const isMine =
                      (message.sender?._id ||
                        message.sender) === currentUserId;

                    return (
                      <div
                        key={message._id}
                        className={`message-row ${
                          isMine ? "mine" : "theirs"
                        }`}
                      >
                        {!isMine && (
                          <Avatar
                            user={selectedUser}
                            size={28}
                          />
                        )}

                        <div className="message-content-wrap">

                          {/* Inline message editor */}
                          {editingMessageId === message._id ? (
                            <div className="message-edit-box">
                              <textarea
                                value={editDraft}
                                maxLength={5000}
                                onChange={(event) =>
                                  setEditDraft(event.target.value)
                                }
                                autoFocus
                              />

                              <div>
                                <button
                                  type="button"
                                  onClick={handleEditCancel}
                                >
                                  Cancel
                                </button>

                                <button
                                  type="button"
                                  onClick={() =>
                                    handleEditSave(message._id)
                                  }
                                  disabled={!editDraft.trim()}
                                >
                                  Save
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div
                              className={`message-bubble ${
                                message.type === "image" ||
                                message.type === "video"
                                  ? "has-attachment"
                                  : ""
                              }`}
                            >
                              {message.type === "image" &&
                                message.attachment?.url && (
                                  <img
                                    className="chat-message-image"
                                    src={getAttachmentUrl(
                                      message.attachment.url
                                    )}
                                    alt="Shared image"
                                    loading="lazy"
                                  />
                                )}

                              {message.type === "video" &&
                                message.attachment?.url && (
                                  <video
                                    className="chat-message-video"
                                    src={getAttachmentUrl(
                                      message.attachment.url
                                    )}
                                    controls
                                    preload="metadata"
                                  />
                                )}

                              {message.content && (
                                <p>{message.content}</p>
                              )}
                            </div>
                          )}

                          {/* Edit and delete buttons for own messages */}
                         {/* Three-dot message menu */}
{editingMessageId !== message._id && (
  <div className="message-menu-wrapper">
    <button
      type="button"
      className="message-menu-trigger"
      aria-label="Message options"
      title="Message options"
      onClick={(event) =>
        toggleMessageMenu(event, message._id)
      }
    >
      ⋯
    </button>

    {openMessageMenu === message._id &&
      menuPosition &&
      createPortal(
        <div
          className="message-menu"
          style={{
            position: "fixed",
            top: `${menuPosition.top}px`,
            left: `${menuPosition.left}px`,
            right: "auto",
            bottom: "auto",
            width: "180px",
            zIndex: 99999,
          }}
        >
          {isMine && message.type === "text" && (
            <button
              type="button"
              onClick={() => {
                handleEditStart(message);
                setOpenMessageMenu(null);
                setMenuPosition(null);
              }}
            >
              Edit
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              handleDeleteMessage(message, "me")
            }
          >
            Delete for me
          </button>

          {isMine && (
            <button
              type="button"
              className="delete-everyone-option"
              onClick={() =>
                handleDeleteMessage(message, "everyone")
              }
            >
              Delete for everyone
            </button>
          )}
        </div>,
        document.body
      )}
  </div>
)}

                          <div className="message-timestamp">
                            {formatTime(message.createdAt)}

                            {message.editedAt && (
                              <span className="message-edited">
                                Edited
                              </span>
                            )}

                            {isMine && message.readAt && (
                              <span className="message-seen">
                                Seen
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}

                {typingUser && (
                  <div className="typing-indicator">
                    <span></span>
                    <span></span>
                    <span></span>
                    <small>Typing...</small>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {error && (
                <p className="messages-error">{error}</p>
              )}

              {/* Message composer and attachment previews */}
              <div className="chat-composer">
                {selectedFiles.length > 0 && (
                  <div className="chat-attachment-preview">
                    <div className="chat-preview-grid">
                      {selectedFiles.map((file, index) => (
                        <div
                          className="chat-preview-item"
                          key={`${file.name}-${file.size}-${index}`}
                        >
                          {file.type.startsWith("image/") ? (
                            <img
                              src={filePreviews[index]}
                              alt={`Attachment ${index + 1}`}
                            />
                          ) : (
                            <video
                              src={filePreviews[index]}
                              muted
                            />
                          )}

                          <button
                            type="button"
                            className="chat-remove-attachment"
                            title="Remove attachment"
                            onClick={() =>
                              setSelectedFiles((previous) =>
                                previous.filter(
                                  (_, fileIndex) =>
                                    fileIndex !== index
                                )
                              )
                            }
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>

                    <small className="chat-attachment-count">
                      {selectedFiles.length} of 5 files selected
                    </small>
                  </div>
                )}

                <form
                  className="chat-input-form"
                  onSubmit={(event) => {
                    event.preventDefault();

                    if (selectedFiles.length) {
                      handleSendAttachment();
                    } else {
                      handleSend(event);
                    }
                  }}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
                    multiple
                    hidden
                    onChange={handleFileSelect}
                  />

                  <button
                    type="button"
                    className="chat-attachment-button"
                    title="Attach up to 5 images or videos"
                    disabled={
                      sending ||
                      uploadProgress ||
                      selectedFiles.length >= 5
                    }
                    onClick={() =>
                      fileInputRef.current?.click()
                    }
                  >
                    +
                  </button>

                  <input
                    ref={messageInputRef}
                    value={messageText}
                    onChange={(event) =>
                      handleTypingInput(event.target.value)
                    }
                    placeholder="Write a message..."
                    maxLength={5000}
                    autoComplete="off"
                  />

                  <button
                    type="submit"
                    disabled={
                      sending ||
                      uploadProgress ||
                      (!messageText.trim() &&
                        selectedFiles.length === 0)
                    }
                  >
                    {uploadProgress
                      ? "Uploading..."
                      : sending
                      ? "Sending..."
                      : "Send"}
                  </button>
                </form>
              </div>
            </>
          )}
        </main>
      </div>

      {error && !activeId && (
        <div className="messages-global-error">
          {error}
        </div>
      )}
    </section>
  );
}
