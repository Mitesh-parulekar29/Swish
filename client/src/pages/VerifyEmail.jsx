import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { verifyEmail } from "../features/auth/authApi";
import SwishLogo from "../components/SwishLogo";
import "./Home.css";

function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const [status, setStatus] = useState(token ? "loading" : "error");
  const [message, setMessage] = useState(token ? "" : "This verification link is invalid.");
  const ran = useRef(false);

  useEffect(() => {
    // The token is single use, so guard against React StrictMode running the effect twice.
    if (!token || ran.current) return;
    ran.current = true;

    verifyEmail(token)
      .then((result) => {
        setStatus("success");
        setMessage(result.message);
      })
      .catch((err) => {
        setStatus("error");
        setMessage(err.message || "Verification failed.");
      });
  }, [token]);

  return (
    <div className="auth-page fade-in">
      <div className="auth-box">
        <Link className="auth-brand" to="/" aria-label="SWISH home">
          <SwishLogo height={24} decorative />
        </Link>

        {status === "loading" && <h1>Verifying...</h1>}

        {status === "success" && (
          <>
            <h1>Email verified.</h1>
            <p className="auth-info">{message}</p>
          </>
        )}

        {status === "error" && (
          <>
            <h1>Link problem.</h1>
            <p className="auth-error" role="alert">{message}</p>
            <p className="auth-info">Sign in to request a new verification link.</p>
          </>
        )}

        <p className="auth-switch">
          <Link to="/login">Go to sign in</Link>
        </p>
      </div>
    </div>
  );
}

export default VerifyEmail;
