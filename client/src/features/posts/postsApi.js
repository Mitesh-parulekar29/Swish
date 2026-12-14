import { API_BASE, ApiError, apiRequest } from "../../utils/apiClient";

const API_URL = `${API_BASE}/api/posts`;

function request(token, path = "", options = {}) {
  return apiRequest(`${API_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
}

function uploadWithProgress(token, formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", API_URL);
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

      reject(
        new ApiError(
          parsed?.message || `Upload failed (${xhr.status})`,
          xhr.status,
          parsed?.code || null,
          parsed
        )
      );
    });

    xhr.addEventListener("error", () => {
      reject(
        new ApiError(
          "Unable to reach the server. Please check your connection.",
          0,
          "NETWORK_ERROR"
        )
      );
    });

    xhr.addEventListener("abort", () => {
      reject(new ApiError("Image upload was cancelled.", 0, "UPLOAD_ABORTED"));
    });

    xhr.send(formData);
  });
}

export const getFeed = (token, { page = 1, limit = 50 } = {}) => {
  const params = new URLSearchParams();
  if (page > 1) params.set("page", String(page));
  if (limit !== 50) params.set("limit", String(limit));
  const query = params.toString();
  return request(token, `/feed${query ? `?${query}` : ""}`);
};

export const getExplorePosts = (token, { page = 1, limit = 24, days } = {}) => {
  const params = new URLSearchParams();
  if (page > 1) params.set("page", String(page));
  if (limit !== 24) params.set("limit", String(limit));
  if (days !== undefined) params.set("days", String(days));
  const query = params.toString();
  return request(token, `/explore${query ? `?${query}` : ""}`);
};

export const getPost = (token, id) => request(token, `/${encodeURIComponent(id)}`);
export const getUserPosts = (token, username) =>
  request(token, `/user/${encodeURIComponent(username)}`);

export const createPost = (token, data, { onProgress } = {}) => {
  if (typeof FormData !== "undefined" && data instanceof FormData) {
    if (typeof onProgress === "function" && typeof XMLHttpRequest !== "undefined") {
      return uploadWithProgress(token, data, onProgress);
    }
    return request(token, "", { method: "POST", body: data });
  }
  return request(token, "", { method: "POST", body: JSON.stringify(data) });
};

export const toggleLike = (token, id) =>
  request(token, `/${encodeURIComponent(id)}/like`, { method: "POST" });
export const addComment = (token, id, text) =>
  request(token, `/${encodeURIComponent(id)}/comments`, {
    method: "POST",
    body: JSON.stringify({ text }),
  });
export const deletePost = (token, id) =>
  request(token, `/${encodeURIComponent(id)}`, { method: "DELETE" });

export const reportPost = (token, id, { reason, description = "" }) =>
  request(token, `/${encodeURIComponent(id)}/report`, {
    method: "POST",
    body: JSON.stringify({ reason, description }),
  });

export const updatePostCaption = (token, id, caption) =>
  request(token, `/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ caption }),
  });
export const getPostLikes = (token, id) => request(token, `/${encodeURIComponent(id)}/likes`);
export const deleteComment = (token, postId, commentId) =>
  request(token, `/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`, {
    method: "DELETE",
  });
