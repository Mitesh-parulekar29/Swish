import { API_BASE, ApiError, apiRequest } from "../../utils/apiClient";

const API_URL = `${API_BASE}/api/auth`;

export { ApiError };

export function getVerificationConfig() {
  return apiRequest(`${API_URL}/verification-config`);
}

export function registerUser(data) {
  return apiRequest(`${API_URL}/register`, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function loginUser(data) {
  return apiRequest(`${API_URL}/login`, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function logoutUser(token) {
  return apiRequest(`${API_URL}/logout`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function getCurrentUser(token) {
  return apiRequest(`${API_URL}/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
}
