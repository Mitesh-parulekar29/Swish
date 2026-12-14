import { API_BASE, ApiError, apiRequest } from "../../utils/apiClient";

const API_URL = `${API_BASE}/api/messages`;

function request(token, path = "", options = {}) {
  return apiRequest(`${API_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
}

/** Sends multipart form data with real upload progress (XHR exposes progress; fetch does not). */
function sendWithProgress(token, path, formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}${path}`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && typeof onProgress === "function") {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    });

    xhr.addEventListener("load", () => {
      let parsed = null;
      if (xhr.responseText) {
        try {
          parsed = JSON.parse(xhr.responseText);
        } catch {
          parsed = null;
        }
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(parsed);
        return;
      }
      reject(new ApiError(parsed?.message || `Failed to send (${xhr.status})`, xhr.status, parsed?.code || null, parsed));
    });
    xhr.addEventListener("error", () =>
      reject(new ApiError("Unable to reach the server. Please check your connection.", 0, "NETWORK_ERROR"))
    );
    xhr.addEventListener("abort", () => reject(new ApiError("Upload cancelled.", 0, "UPLOAD_ABORTED")));

    xhr.send(formData);
  });
}

export const listConversations = (token) => request(token, "/conversations");
export const getUnreadMessageCount = (token) => request(token, "/unread-count");
export const openConversation = (token, recipientId) =>
  request(token, "/conversations", { method: "POST", body: JSON.stringify({ recipientId }) });
export const listMessages = (token, conversationId, { before, limit } = {}) => {
  const params = new URLSearchParams();
  if (before) params.set("before", before);
  if (limit) params.set("limit", String(limit));
  const query = params.toString();
  return request(token, `/conversations/${encodeURIComponent(conversationId)}/messages${query ? `?${query}` : ""}`);
};
export const sendTextMessage = (token, conversationId, text) =>
  request(token, `/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: "POST",
    body: JSON.stringify({ text }),
  });
export const sendImageMessage = (token, conversationId, { text = "", file }, { onProgress } = {}) => {
  const formData = new FormData();
  if (text) formData.append("text", text);
  formData.append("image", file);
  return sendWithProgress(token, `/conversations/${encodeURIComponent(conversationId)}/messages`, formData, onProgress);
};
export const markConversationRead = (token, conversationId) =>
  request(token, `/conversations/${encodeURIComponent(conversationId)}/read`, { method: "POST" });
export const getConversationHeader = (token, conversationId) =>
  request(token, `/conversations/${encodeURIComponent(conversationId)}`);
/** Permanently deletes the viewer's history with this person. The other person keeps theirs. */
export const deleteConversation = (token, conversationId) =>
  request(token, `/conversations/${encodeURIComponent(conversationId)}`, { method: "DELETE" });

export const editMessage = (token, messageId, text) =>
  request(token, `/messages/${encodeURIComponent(messageId)}`, {
    method: "PATCH",
    body: JSON.stringify({ text }),
  });
/** scope "me" hides the message for the viewer only; "everyone" (sender only) removes it for both. */
export const deleteMessage = (token, messageId, scope) =>
  request(token, `/messages/${encodeURIComponent(messageId)}?scope=${scope}`, { method: "DELETE" });
