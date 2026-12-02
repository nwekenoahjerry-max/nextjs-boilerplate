"use client";

import { useEffect, useState, type FormEvent } from "react";
import ClerkMeBrand from "../../components/clerkme-brand";
import "./google-auth.css";


type AuthMode = "signin" | "signup" | "forgot" | "pending";

type ApiResponse = {
  error?: string;
  message?: string;
  code?: string;
  verificationPending?: boolean;
  ok?: boolean;
  verificationRequired?: boolean;
  user?: unknown;
};

function rememberAuthenticatedSession() {
  try {
    window.localStorage.setItem("clerkme:session-seen:v1", "1");
    window.localStorage.removeItem("clerkme:explicit-sign-out:v1");
  } catch {
    // The HttpOnly server cookie remains authoritative.
  }
}

async function readApiResponse(response: Response): Promise<ApiResponse> {
  const body = await response.text();
  try {
    return body ? JSON.parse(body) as ApiResponse : {};
  } catch {
    const title = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
      ?.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    const detail = title ? `: ${title}` : "";
    throw new Error(`ClerkMe received an unexpected server response (HTTP ${response.status}${detail}). Please reload and try again. If this continues, contact support.`);
  }
}

export default function LoginPage() {
  const [mode, setMode] = useState<AuthMode>("signin");
  const [googleError, setGoogleError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store", credentials: "same-origin" })
      .then(r => { if (r.ok) { rememberAuthenticatedSession(); window.location.replace("/"); } })
      .catch(() => {});
    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "signup") setMode("signup");
    if (params.get("verified") === "1") {
      setNotice("Your email address is verified. You can now sign in.");
    }
    if (params.get("google") === "error") {
      setGoogleError("Google sign-in could not be completed. Please try again.");
    } else if (params.get("google") === "cancelled") {
      setGoogleError("Google sign-in was cancelled. You can try again whenever you are ready.");
    }
  }, []);

  const clearMessages = () => { setError(""); setNotice(""); };

  const switchMode = (next: AuthMode) => {
    setMode(next);
    clearMessages();
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setShowConfirmPassword(false);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (mode === "signup" && password !== confirmPassword) {
      setError("Your passwords do not match. Please check them and try again.");
      return;
    }
    setBusy(true);
    clearMessages();
    try {
      const endpoint = mode === "signup" ? "/api/auth/register"
        : mode === "forgot" ? "/api/auth/forgot-password" : "/api/auth/login";
      const payload = mode === "signup" ? { name, email, password } : mode === "forgot" ? { email } : { email, password };
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload)
      });
      const data = await readApiResponse(response);
      if (!response.ok) {
        if (data.code === "EMAIL_NOT_VERIFIED" || data.verificationPending) {
          setMode("pending");
          setNotice(data.error || "Your account is ready. Verify your email address to continue.");
        } else {
          throw new Error(data.error || "We could not complete that request.");
        }
        return;
      }
      if (mode === "signup") {
        setMode("pending");
        setNotice("We have sent a verification link to your email address. Open it to activate your ClerkME account.");
      } else if (mode === "forgot") {
        setNotice(data.message || "If a verified account exists for this address, a password-reset link has been sent.");
      } else {
        rememberAuthenticatedSession();
        window.location.replace("/?welcome=1");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not complete that request.");
    } finally {
      setBusy(false);
    }
  };

  const resendVerification = async () => {
    if (busy) return;
    setBusy(true);
    clearMessages();
    try {
      const response = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email })
      });
      const data = await readApiResponse(response);
      if (!response.ok) throw new Error(data.error || "We could not send a new verification email.");
      setNotice(data.message || "Check your inbox for a new verification link.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not send a new verification email.");
    } finally {
      setBusy(false);
    }
  };

  const isPending = mode === "pending";
  const isForgot = mode === "forgot";
  const isSignup = mode === "signup";

  return (
    <main className="auth-page">
      <section className="auth-card">
        <ClerkMeBrand caption="CLINICAL COMPANION" className="auth-brand"/>
        <div className="eyebrow">WELCOME TO CLERKME · EMAIL AND GOOGLE SIGN-IN</div>
        <h1>{isPending ? "Check your inbox." : isForgot ? "Reset your password." : isSignup ? "Create your account." : <>Sign in to your<br/>clinical workspace.</>}</h1>
        <p className="auth-copy">
          {isPending ? "We need to verify your email address before you can access your clinical learning workspace."
            : isForgot ? "Enter the email address linked to your ClerkME account. We will send a secure reset link if an account exists."
            : isSignup ? "Create an account with any email address. You do not need a Gmail account."
            : "Access your saved cases, study materials and learning progress."}
        </p>

        {isPending ? (
          <div className="auth-pending-panel">
            <div className="auth-pending-icon">✉</div>
            <strong>Verification required</strong>
            <span>Check your inbox and spam folder. The verification link expires after 24 hours.</span>
            <label className="auth-field">
              <span>Email address</span>
              <input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" required/>
            </label>
            <button className="auth-submit" type="button" disabled={busy || !email} onClick={resendVerification}>
              {busy ? "Sending…" : "Resend verification email"}
            </button>
            <button className="auth-text-button" type="button" onClick={() => switchMode("signin")}>Back to sign in</button>
          </div>
        ) : isForgot ? (
          <form className="auth-form" onSubmit={handleSubmit}>
            <label className="auth-field">
              <span>Email address</span>
              <input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" required maxLength={254}/>
            </label>
            <button className="auth-submit" type="submit" disabled={busy}>{busy ? "Sending reset link…" : "Send password-reset link"}</button>
            <button className="auth-text-button" type="button" onClick={() => switchMode("signin")}>Back to sign in</button>
          </form>
        ) : (
          <>
            <div className="auth-method-title">Use your email and password</div>
            <div className="auth-tabs" role="tablist" aria-label="Account access">
              <button type="button" role="tab" aria-selected={!isSignup} className={!isSignup ? "active" : ""} onClick={() => switchMode("signin")}>Sign in</button>
              <button type="button" role="tab" aria-selected={isSignup} className={isSignup ? "active" : ""} onClick={() => switchMode("signup")}>Create account</button>
            </div>
            <form className="auth-form" onSubmit={handleSubmit}>
              {isSignup && <label className="auth-field">
                <span>Full name</span>
                <input type="text" value={name} onChange={e => setName(e.target.value)} autoComplete="name" required minLength={2} maxLength={100}/>
              </label>}
              <label className="auth-field">
                <span>Email address</span>
                <input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" required maxLength={254}/>
              </label>
              <label className="auth-field">
                <span>Password</span>
                <div className="auth-password-wrap">
                  <input type={showPassword ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} autoComplete={isSignup ? "new-password" : "current-password"} required minLength={isSignup ? 12 : undefined} maxLength={128}/>
                  <button className="auth-password-toggle" type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}>
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
                {isSignup && <small>Use at least 12 characters.</small>}
              </label>
              {isSignup && <label className="auth-field">
                <span>Confirm password</span>
                <div className="auth-password-wrap">
                  <input type={showConfirmPassword ? "text" : "password"} value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} autoComplete="new-password" required minLength={12} maxLength={128} aria-invalid={confirmPassword.length > 0 && password !== confirmPassword}/>
                  <button className="auth-password-toggle" type="button" onClick={() => setShowConfirmPassword(value => !value)} aria-label={showConfirmPassword ? "Hide confirmation password" : "Show confirmation password"} aria-pressed={showConfirmPassword}>
                    {showConfirmPassword ? "Hide" : "Show"}
                  </button>
                </div>
                {confirmPassword.length > 0 && (
                  <small className={password === confirmPassword ? "auth-password-match" : "auth-password-mismatch"}>
                    {password === confirmPassword ? "Passwords match." : "Passwords do not match yet."}
                  </small>
                )}
              </label>}
              {!isSignup && <div className="auth-forgot-row"><button type="button" className="auth-text-button" onClick={() => switchMode("forgot")}>Forgot password?</button></div>}
              <button className="auth-submit" type="submit" disabled={busy || (isSignup && password !== confirmPassword)}>{busy ? "Please wait…" : isSignup ? "Create account" : "Sign in with email"}</button>
            </form>
            <div className="auth-divider"><span>or continue with Google</span></div>
            <a className="auth-google-oauth-button" href="/api/auth/google/start">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v2.79h3.87c2.27-2.09 3.57-5.17 3.57-8.43Z"/>
                <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.95-2.9l-3.87-2.79c-1.07.72-2.43 1.14-4.08 1.14-3.14 0-5.8-2.12-6.75-4.97H1.25v2.88A12 12 0 0 0 12 24Z"/>
                <path fill="#FBBC05" d="M5.25 14.48A7.2 7.2 0 0 1 4.88 12c0-.86.15-1.7.37-2.48V6.64H1.25A12 12 0 0 0 0 12c0 1.94.47 3.77 1.25 5.36l4-2.88Z"/>
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.36.61 4.61 1.82l3.45-3.45C17.95 1.16 15.24 0 12 0A12 12 0 0 0 1.25 6.64l4 2.88C6.2 6.87 8.86 4.75 12 4.75Z"/>
              </svg>
              <span>Continue with Google</span>
            </a>
            <p className="auth-google-note">One Google sign-in for ClerkMe. Approve Drive access once so your lecture recordings can be saved to your Google Drive.</p>
          </>
        )}

        {notice && <p className="auth-message" role="status">{notice}</p>}
        {error && <p className="auth-error" role="alert">{error}</p>}
        {googleError && <p className="auth-error" role="alert">{googleError}</p>}
        <small className="auth-privacy">By continuing, you agree to use ClerkME responsibly. Do not enter identifiable patient information unless your institution and applicable privacy requirements authorise it.</small>
        <a className="auth-back" href="/">← Back to ClerkME</a>
      </section>
      {busy && (
        <div className="auth-busy-overlay" role="status" aria-live="polite">
          <div className="auth-busy-card">
            <div className="auth-busy-logo"><img src="/clerkme-mark-navy.svg" alt="" width="56" height="56" decoding="async"/></div>
            <strong>{isForgot ? "Sending your reset link" : mode === "pending" ? "Sending your verification email" : isSignup ? "Creating your ClerkME account" : "Signing you in"}</strong>
            <span>Securely processing your request…</span>
          </div>
        </div>
      )}
    </main>
  );
}
