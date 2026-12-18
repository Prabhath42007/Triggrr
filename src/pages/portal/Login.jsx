import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { usePortalAuth } from "@/context/PortalAuthContext";
import PortalIcon from "@/components/portal/PortalIcon";

function getSignInErrorMessage(error) {
  const message = error?.message || "";
  if (/invalid login credentials/i.test(message)) {
    return "Email or password is incorrect. If you normally sign in with Google, your Google password is not automatically a Triggrr password. Use “Forgot password?” to set a password for email sign-in.";
  }
  if (/email not confirmed/i.test(message)) {
    return "Confirm your email address using the link Supabase sent before signing in with email and password.";
  }
  if (/too many requests/i.test(message)) {
    return "Too many sign-in attempts. Wait a few minutes before trying again.";
  }
  return message || "Email sign-in could not be completed. Try again.";
}

export default function PortalLogin() {
  const { session, configured, signIn, signInWithGoogle, resetPassword } = usePortalAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  if (session) return <Navigate to="/portal" replace />;

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const result = await signIn(email.trim(), password);
      if (result.error) setError(getSignInErrorMessage(result.error));
    } catch (err) {
      setError(getSignInErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleSignIn() {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const result = await signInWithGoogle();
      if (result.error) {
        setBusy(false);
        setError(result.error.message || "Google sign-in could not be started.");
      }
    } catch (err) {
      setBusy(false);
      setError(err.message || "Google sign-in could not be started.");
    }
  }

  async function handleReset() {
    setError("");
    setNotice("");
    if (!email.trim()) {
      setError("Enter the email address for your Triggrr account first.");
      return;
    }
    setBusy(true);
    try {
      const result = await resetPassword(email.trim());
      if (result.error) {
        setError(result.error.message);
      } else {
        setNotice("Check your email for a password-reset link. Open it in this browser and set a Triggrr password. You can then use that password for email sign-in.");
      }
    } catch (err) {
      setError(err.message || "Could not send the password-reset email.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#090918] px-4 py-12 text-white">
      <img
        src="/og-image.png"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-0 w-[min(900px,125vw)] -translate-x-1/2 select-none opacity-[0.10] mix-blend-screen"
      />
      <div className="pointer-events-none absolute -left-40 top-0 h-[500px] w-[500px] rounded-full bg-purple-700/20 blur-[130px]" />
      <div className="pointer-events-none absolute -bottom-40 right-0 h-[450px] w-[450px] rounded-full bg-cyan-500/10 blur-[130px]" />
      <div className="relative z-10 w-full max-w-[440px]">
        <Link to="/" title="Go to Triggrr website" className="mb-9 flex items-center justify-center gap-3">
          <img src="/logo.png" alt="Triggrr logo" className="h-12 w-12 rounded-xl object-contain drop-shadow-[0_0_16px_rgba(124,58,237,.25)]" />
          <span className="text-3xl font-extrabold tracking-tight">Triggrr</span>
        </Link>
        <div className="rounded-3xl border border-white/[0.09] bg-[#131329]/90 p-7 shadow-[0_25px_90px_rgba(0,0,0,.45)] backdrop-blur-xl sm:p-9">
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-purple-300">Client workspace</p>
          <h1 className="text-2xl font-bold tracking-tight">Welcome back</h1>
          <p className="mt-2 text-sm leading-6 text-slate-400">Sign in to manage your Triggrr automations and connected applications.</p>

          {!configured && (
            <div className="mt-6 rounded-xl border border-amber-400/25 bg-amber-400/[0.07] p-4 text-sm leading-6 text-amber-100">
              Portal authentication is not configured yet. Add the Supabase project URL and publishable key before enabling sign-in.
            </div>
          )}
          {error && <div role="alert" className="mt-5 rounded-xl border border-red-400/20 bg-red-500/10 p-3 text-sm leading-6 text-red-200">{error}</div>}
          {notice && <div role="status" className="mt-5 rounded-xl border border-emerald-400/20 bg-emerald-500/10 p-3 text-sm leading-6 text-emerald-200">{notice}</div>}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={busy || !configured}
            title="Sign in to Triggrr with your Google account"
            className="mt-7 flex w-full items-center justify-center gap-3 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-3.5 text-sm font-semibold text-white transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true" focusable="false">
              <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.7-.4-4H24v7.6h11c-.5 2.5-2 4.6-4.2 6l6.4 5C41 35.7 43.6 30.5 43.6 24.5z" />
              <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.4-5c-1.8 1.2-4.1 1.9-7.1 1.9-5.4 0-10-3.6-11.6-8.5l-6.6 5.1C9.2 39.4 16 44 24 44z" />
              <path fill="#FBBC05" d="M12.4 27.5c-.4-1.2-.7-2.4-.7-3.5s.2-2.4.7-3.5l-6.6-5.1C4.7 17.9 4 20.9 4 24s.7 6.1 1.8 8.6l6.6-5.1z" />
              <path fill="#EA4335" d="M24 11.5c3 0 5.7 1 7.8 3l5.8-5.8C34.1 5.4 29.5 4 24 4 16 4 9.2 8.6 5.8 15.4l6.6 5.1c1.6-4.9 6.2-9 11.6-9z" />
            </svg>
            Continue with Google
          </button>

          <div className="my-6 flex items-center gap-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-600">
            <span className="h-px flex-1 bg-white/10" /> or email <span className="h-px flex-1 bg-white/10" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <label className="block" htmlFor="portal-email">
              <span className="mb-2 block text-sm font-medium text-slate-300">Email address</span>
              <input
                id="portal-email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@company.com"
                className="w-full rounded-xl border border-white/10 bg-[#0b0b1d] px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-purple-400/70 focus:ring-4 focus:ring-purple-500/10"
              />
            </label>
            <label className="block" htmlFor="portal-password">
              <span className="mb-2 block text-sm font-medium text-slate-300">Password</span>
              <div className="relative">
                <input
                  id="portal-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter your Triggrr password"
                  className="w-full rounded-xl border border-white/10 bg-[#0b0b1d] px-4 py-3.5 pr-12 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-purple-400/70 focus:ring-4 focus:ring-purple-500/10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  disabled={!password}
                  title={showPassword ? "Hide password" : "Show password"}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute inset-y-0 right-2 flex w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/[0.06] hover:text-white disabled:cursor-default disabled:opacity-40"
                >
                  <PortalIcon name={showPassword ? "eyeOff" : "eye"} size={19} />
                </button>
              </div>
            </label>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleReset}
                disabled={busy || !configured}
                title="Email a link to set or reset your Triggrr password"
                className="text-xs font-semibold text-purple-300 transition hover:text-cyan-300 disabled:opacity-40"
              >
                Forgot password?
              </button>
            </div>
            <button
              type="submit"
              disabled={busy || !configured}
              title="Sign in with your Triggrr email and password"
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-700 via-purple-600 to-indigo-600 px-4 py-3.5 text-sm font-bold text-white shadow-[0_8px_28px_rgba(124,58,237,.28)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? "Please wait..." : "Sign in with email"}
              {!busy && <PortalIcon name="arrow" size={17} />}
            </button>
          </form>
          <p className="mt-7 text-center text-xs leading-5 text-slate-500">Client accounts are created by Triggrr. Contact support if you need an invitation.</p>
        </div>
        <p className="mt-6 text-center text-xs text-slate-600">© {new Date().getFullYear()} Triggrr. All rights reserved.</p>
      </div>
    </div>
  );
}
