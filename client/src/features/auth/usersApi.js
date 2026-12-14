import { API_BASE, apiRequest } from "../../utils/apiClient";

const API_URL = `${API_BASE}/api/users`;

function request(token, path, options = {}) {
  return apiRequest(`${API_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
}

export const getMyProfile = (token) => request(token, "/me");
export const updateMyProfile = (token, data) =>
  request(token, "/me", { method: "PATCH", body: JSON.stringify(data) });
export const uploadMyAvatar = (token, file) => {
  const formData = new FormData();
  formData.append("avatar", file);
  return request(token, "/me/avatar", { method: "POST", body: formData });
};
export const deleteMyAvatar = (token) => request(token, "/me/avatar", { method: "DELETE" });

export const getSuggestions = (token) => request(token, "/suggestions");
export const searchUsers = (token, q) => request(token, `/search?q=${encodeURIComponent(q)}`);
export const getUser = (token, username) => request(token, `/${encodeURIComponent(username)}`);
export const followUser = (token, id) => request(token, `/${id}/follow`, { method: "POST" });
export const unfollowUser = (token, id) => request(token, `/${id}/follow`, { method: "DELETE" });

export const getFollowers = (token, userId) => request(token, `/${encodeURIComponent(userId)}/followers`);
export const getFollowing = (token, userId) => request(token, `/${encodeURIComponent(userId)}/following`);
