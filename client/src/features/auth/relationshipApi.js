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

export const listIncomingFollowRequests = (token) => request(token, "/requests/incoming");
export const acceptFollowRequest = (token, id) => request(token, `/requests/${id}/accept`, { method: "POST" });
export const rejectFollowRequest = (token, id) => request(token, `/requests/${id}/reject`, { method: "POST" });
export const blockUser = (token, id) => request(token, `/${id}/block`, { method: "POST" });
export const unblockUser = (token, id) => request(token, `/${id}/block`, { method: "DELETE" });
export const listBlockedUsers = (token) => request(token, "/me/blocked");
export const updatePrivacy = (token, isPrivate) =>
  request(token, "/me", { method: "PATCH", body: JSON.stringify({ isPrivate }) });
