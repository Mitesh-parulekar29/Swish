
const API_URL = "http://localhost:5000/api/messages";

async function request(token, path = "", options = {}) {
  const isFormData = options.body instanceof FormData;

  const headers = {
    Authorization: `Bearer ${token}`,
    ...(isFormData
      ? {}
      : { "Content-Type": "application/json" }),
    ...(options.headers || {}),
  };

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });

  const result = await response.json();

  if (!response.ok) {
    throw new Error(
      result.message || "Message request failed"
    );
  }

  return result;
}

// Get all conversations.
export const getConversations = (token) =>
  request(token);

// Create a new conversation.
export const createConversation = (token, recipientId) =>
  request(token, "/conversations", {
    method: "POST",
    body: JSON.stringify({ recipientId }),
  });

// Get messages from a conversation.
export const getMessages = (token, conversationId) =>
  request(token, `/conversations/${conversationId}`);

// Send a text message.
export const sendMessage = (
  token,
  conversationId,
  content
) =>
  request(token, `/conversations/${conversationId}`, {
    method: "POST",
    body: JSON.stringify({ content }),
  });

// Send an image or video attachment.
export const sendAttachment = (
  token,
  conversationId,
  file,
  caption = ""
) => {
  const formData = new FormData();

  formData.append("attachment", file);

  if (caption.trim()) {
    formData.append("content", caption.trim());
  }

  return request(token, `/conversations/${conversationId}`, {
    method: "POST",
    body: formData,
  });
};

// Edit your own text message.
export const editMessage = (
  token,
  conversationId,
  messageId,
  content
) =>
  request(
    token,
    `/${conversationId}/${messageId}`,
    {
      method: "PUT",
      body: JSON.stringify({ content }),
    }
  );

// Delete a message for yourself or for everyone.
export const deleteMessage = (
  token,
  conversationId,
  messageId,
  deleteType = 'me'
) =>
  request(
    token,
    `/${conversationId}/${messageId}`,
    {
      method: 'DELETE',
      body: JSON.stringify({ deleteType }),
    }
  );

// Mark conversation messages as read.
export const markMessagesAsRead = (
  token,
  conversationId
) =>
  request(token, `/conversations/${conversationId}/read`, {
    method: "PUT",
  });

// Get total unread message count.
export const getUnreadCount = (token) =>
  request(token, "/unread-count");
