import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentUser, logoutUser } from "./authApi";
import { AuthContext } from "./authContext";
import { disconnectSocket } from "../messages/socketService";

const TOKEN_STORAGE_KEY = "swish_token";

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_STORAGE_KEY));
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(localStorage.getItem(TOKEN_STORAGE_KEY)));
  const [sessionError, setSessionError] = useState("");
  const [retryCounter, setRetryCounter] = useState(0);

  // Prevents redundant /me fetch right after login() when user object was already returned.
  const skipFetchForTokenRef = useRef(null);

  useEffect(() => {
    let active = true;

    async function loadUser() {
      if (!token) {
        if (active) {
          setUser(null);
          setSessionError("");
          setLoading(false);
        }
        return;
      }

      if (skipFetchForTokenRef.current === token) {
        skipFetchForTokenRef.current = null;
        if (active) {
          setSessionError("");
          setLoading(false);
        }
        return;
      }

      if (active) {
        setLoading(true);
      }

      try {
        const result = await getCurrentUser(token);
        if (active) {
          setUser(result.data.user);
          setSessionError("");
        }
      } catch (err) {
        if (!active) return;

        // Clear persisted credentials only when the server explicitly rejects the token/account.
        if (err?.status === 401 || err?.status === 403) {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          setToken(null);
          setUser(null);
          setSessionError("");
        } else {
          // Preserve token on temporary network or server errors so a refresh does not log out the user.
          setSessionError(err?.message || "Unable to verify session. Please retry.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadUser();
    return () => {
      active = false;
    };
  }, [token, retryCounter]);

  useEffect(() => {
    function handleStorageChange(event) {
      if (event.key !== TOKEN_STORAGE_KEY) return;
      const nextToken = event.newValue;
      setToken(nextToken);
      if (!nextToken) {
        setUser(null);
        setSessionError("");
      }
    }

    window.addEventListener("storage", handleStorageChange);
    return () => window.removeEventListener("storage", handleStorageChange);
  }, []);

  const login = useCallback((newToken, nextUser = null) => {
    localStorage.setItem(TOKEN_STORAGE_KEY, newToken);
    if (nextUser) {
      skipFetchForTokenRef.current = newToken;
      setUser(nextUser);
    } else {
      skipFetchForTokenRef.current = null;
    }
    setSessionError("");
    setLoading(false);
    setToken(newToken);
  }, []);

  const logout = useCallback(() => {
    const activeToken = token || localStorage.getItem(TOKEN_STORAGE_KEY);
    skipFetchForTokenRef.current = null;
    disconnectSocket();
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setUser(null);
    setSessionError("");
    setLoading(false);

    if (activeToken) {
      logoutUser(activeToken).catch(() => {});
    }
  }, [token]);

  const retrySession = useCallback(() => {
    setSessionError("");
    setRetryCounter((count) => count + 1);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        loading,
        sessionError,
        retrySession,
        login,
        logout,
        token,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
