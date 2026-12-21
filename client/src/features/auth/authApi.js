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

export function verifyEmail(token) {
  return apiRequest(`${API_URL}/verify-email`, {
    method: "POST",
    body: JSON.stringify({ token }),
  });
}

export function resendVerification(email) {
  return apiRequest(`${API_URL}/resend-verification`, {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export function changePassword(token, currentPassword, newPassword) {
  return apiRequest(`${API_URL}/change-password`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export function deactivateAccount(token, password) {
  return apiRequest(`${API_URL}/deactivate`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ password }),
  });
}

export function deleteAccount(token, password, confirmation) {
  return apiRequest(`${API_URL}/delete-account`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ password, confirmation }),
  });
}
