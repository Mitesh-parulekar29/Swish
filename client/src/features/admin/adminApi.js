import { API_BASE, ApiError, apiRequest } from "../../utils/apiClient";

const API_URL = `${API_BASE}/api/admin`;

export { ApiError as AdminApiError };

function request(token, path, options = {}) {
  return apiRequest(`${API_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
}

export function getAdminUsers(token, { status = "", role = "", page = 1, limit = 20 } = {}) {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (role) params.set("role", role);
  if (page) params.set("page", String(page));
  if (limit) params.set("limit", String(limit));
  const query = params.toString();
  return request(token, `/users${query ? `?${query}` : ""}`);
}

export function provisionAdminAccount(token, payload) {
  return request(token, "/users/admin", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function verifyAdminUser(token, userId, approved = true) {
  return request(token, `/users/${encodeURIComponent(userId)}/verify`, {
    method: "PATCH",
    body: JSON.stringify({ approved }),
  });
}

export function updateAdminUserRole(token, userId, role) {
  return request(token, `/users/${encodeURIComponent(userId)}/role`, {
    method: "PATCH",
    body: JSON.stringify({ role }),
  });
}

export function suspendAdminUser(token, userId, { suspended = true, reason = "" } = {}) {
  return request(token, `/users/${encodeURIComponent(userId)}/suspend`, {
    method: "PATCH",
    body: JSON.stringify({ suspended, reason }),
  });
}

export function getAdminReports(token, { status = "", reason = "", page = 1, limit = 15 } = {}) {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (reason) params.set("reason", reason);
  if (page) params.set("page", String(page));
  if (limit) params.set("limit", String(limit));
  const query = params.toString();
  return request(token, `/reports${query ? `?${query}` : ""}`);
}

export function reviewAdminReport(token, reportId, { action, notes = "" }) {
  return request(token, `/reports/${encodeURIComponent(reportId)}`, {
    method: "PATCH",
    body: JSON.stringify({ action, notes }),
  });
}

export function getCampusMembers(token) {
  return request(token, "/campus-members");
}

export function addCampusMember(token, payload) {
  return request(token, "/campus-members", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function removeCampusMember(token, memberId) {
  return request(token, `/campus-members/${encodeURIComponent(memberId)}`, {
    method: "DELETE",
  });
}
