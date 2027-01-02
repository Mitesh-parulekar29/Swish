import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getVerificationConfig, registerUser, resendVerification } from "../features/auth/authApi";
import SwishLogo from "../components/SwishLogo";
import "./Home.css";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function Register() {
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    role: "student",
  });

  const [campusConfig, setCampusConfig] = useState(null);
  const [error, setError] = useState("");
  const [submittedResult, setSubmittedResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [resendState, setResendState] = useState({ busy: false, message: "" });

  useEffect(() => {
    let active = true;
    getVerificationConfig()
      .then((res) => {
        if (active) setCampusConfig(res.data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  function updateField(e) {
    setForm((prev) => ({
      ...prev,
      [e.target.name]: e.target.value,
    }));
  }

  function validateForm() {
    const trimmedName = form.name.trim();
    const trimmedEmail = form.email.trim().toLowerCase();

    if (trimmedName.length < 2 || trimmedName.length > 80) {
      return "Full name must be between 2 and 80 characters.";
    }
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      return "Please enter a valid campus email address.";
    }
    if (form.password.length < 8) {
      return "Password must be at least 8 characters long.";
    }
    if (!/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) {
      return "Password must include at least one letter and one number.";
    }
    if (form.role !== "student" && form.role !== "faculty") {
      return "Please select Student or Faculty.";
    }
    return null;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (loading) return;

    const validationError = validateForm();
    if (validationError) {
      setError(validationError);
      return;
    }

    setError("");
    setLoading(true);

    try {
      const result = await registerUser({
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        role: form.role,
      });
      setSubmittedResult(result);
    } catch (err) {
      setError(err.message || "Registration failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    if (resendState.busy) return;
    setResendState({ busy: true, message: "" });
    try {
      const res = await resendVerification(form.email.trim().toLowerCase());
      setResendState({ busy: false, message: res.message });
    } catch (err) {
      setResendState({ busy: false, message: err.message || "Could not resend the email." });
    }
  }

  if (submittedResult) {
    return (
      <div className="auth-page fade-in">
        <div className="auth-box">
          <Link className="auth-brand" to="/" aria-label="SWISH home">
          <SwishLogo height={24} decorative />
        </Link>
          <h1>Check your email.</h1>
          <p className="auth-subtitle">{submittedResult.message}</p>
          <div className="auth-info">
            <p>
              Two steps before you can sign in: confirm your email with the link we sent, then
              wait for an administrator to approve your campus account.
            </p>
          </div>
          {resendState.message && <p className="auth-success">{resendState.message}</p>}
          <p className="auth-switch">
            Didn&apos;t get it?{" "}
            <button type="button" className="auth-link-button" onClick={handleResend} disabled={resendState.busy}>
              {resendState.busy ? "Sending..." : "Resend link"}
            </button>
          </p>
          <p className="auth-switch">
            Already verified and approved? <Link to="/login">Sign in</Link>
          </p>
        </div>
      </div>
    );
  }

  const domainHint =
    campusConfig?.domainsConfigured && campusConfig.allowedDomains.length > 0
      ? `Approved domains: ${campusConfig.allowedDomains.join(", ")}`
      : campusConfig?.mode === "roster"
        ? "Registration requires a campus-roster-approved email."
        : "Join your verified campus community.";

  return (
    <div className="auth-page fade-in">
      <div className="auth-box">
        <Link className="auth-brand" to="/" aria-label="SWISH home">
          <SwishLogo height={24} decorative />
        </Link>

        <h1>Create your account.</h1>
        <p className="auth-subtitle">{domainHint}</p>

        <form onSubmit={handleSubmit} noValidate>
          <input
            name="name"
            placeholder="Full name"
            aria-label="Full name"
            value={form.name}
            onChange={updateField}
            autoComplete="name"
            required
          />

          <input
            name="email"
            type="email"
            placeholder="Campus email"
            aria-label="Campus email"
            value={form.email}
            onChange={updateField}
            autoComplete="email"
            required
          />

          <input
            name="password"
            type="password"
            placeholder="Password (8+ chars, letters & numbers)"
            aria-label="Password"
            value={form.password}
            onChange={updateField}
            autoComplete="new-password"
            required
          />

          <select name="role" value={form.role} onChange={updateField} aria-label="Campus role">
            <option value="student">Student</option>
            <option value="faculty">Faculty</option>
          </select>

          {error && <p className="auth-error" role="alert">{error}</p>}

          <button type="submit" disabled={loading} className={loading ? "loading" : ""}>
            {loading ? "Creating..." : "Create account"}
          </button>
        </form>

        <p className="auth-switch">
          Already have an account?{" "}
          <Link to="/login">Sign in</Link>
        </p>
      </div>
    </div>
  );
}

export default Register;
