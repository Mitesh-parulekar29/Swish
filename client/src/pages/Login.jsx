import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { loginUser, resendVerification } from "../features/auth/authApi";
import { useToast } from "../features/toast/ToastContext";
import { useAuth } from "../features/auth/authContext";
import SwishLogo from "../components/SwishLogo";
import "./Home.css";

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [needsEmailVerify, setNeedsEmailVerify] = useState(false);
  const [resendMessage, setResendMessage] = useState("");
  const [resending, setResending] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  async function handleSubmit(e) {
    e.preventDefault();
    if (loading) return;

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setError("Email and password are required.");
      return;
    }

    setError("");
    setNeedsEmailVerify(false);
    setResendMessage("");
    setLoading(true);

    try {
      const result = await loginUser({ email: trimmedEmail, password });
      login(result.data.token, result.data.user);
      if (result.data.reactivated) toast.success("Welcome back! Your account has been reactivated.");
      navigate("/home", { replace: true });
    } catch (err) {
      if (err?.code === "EMAIL_NOT_VERIFIED") setNeedsEmailVerify(true);
      setError(err.message || "Login failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    if (resending) return;
    setResending(true);
    setResendMessage("");
    try {
      const res = await resendVerification(email.trim().toLowerCase());
      setResendMessage(res.message);
    } catch (err) {
      setResendMessage(err.message || "Could not resend the email.");
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="auth-page fade-in">
      <div className="auth-box">
        <Link className="auth-brand" to="/" aria-label="SWISH home">
          <SwishLogo height={24} decorative />
        </Link>

        <h1>Welcome back.</h1>
        <p className="auth-subtitle">Sign in with your verified campus account.</p>

        <form onSubmit={handleSubmit} noValidate>
          <input
            type="email"
            placeholder="Campus email"
            aria-label="Campus email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />

          <input
            type="password"
            placeholder="Password"
            aria-label="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />

          {error && <p className="auth-error" role="alert">{error}</p>}

          {needsEmailVerify && (
            <p className="auth-info">
              Didn&apos;t get the email?{" "}
              <button type="button" className="auth-link-button" onClick={handleResend} disabled={resending}>
                {resending ? "Sending..." : "Resend link"}
              </button>
            </p>
          )}
          {resendMessage && <p className="auth-success">{resendMessage}</p>}

          <button type="submit" disabled={loading} className={loading ? "loading" : ""}>
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <p className="auth-switch">
          Don't have an account?{" "}
          <Link to="/register">Create one</Link>
        </p>
        <p className="auth-switch auth-return-link">
          <Link to="/">Back to SWISH home</Link>
        </p>
      </div>
    </div>
  );
}

export default Login;
