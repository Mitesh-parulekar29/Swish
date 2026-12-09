import { API_BASE, apiRequest } from "../../utils/apiClient";

const NOTIFICATIONS_API = `${API_BASE}/api/notifications`;

function authHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
  };
}

export async function getNotifications(token, { page = 1, limit = 15, unreadOnly } = {}) {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (unreadOnly !== undefined) {
    params.set("unreadOnly", String(Boolean(unreadOnly)));
  }

  return apiRequest(`${NOTIFICATIONS_API}?${params.toString()}`, {
    headers: authHeaders(token),
  });
}

export async function getUnreadNotificationCount(token) {
  return apiRequest(`${NOTIFICATIONS_API}/unread-count`, {
    headers: authHeaders(token),
  });
}

export async function markNotificationRead(token, notificationId) {
  return apiRequest(`${NOTIFICATIONS_API}/${notificationId}/read`, {
    method: "PATCH",
    headers: authHeaders(token),
  });
}

export async function markAllNotificationsRead(token) {
  return apiRequest(`${NOTIFICATIONS_API}/read-all`, {
    method: "PATCH",
    headers: authHeaders(token),
  });
}
