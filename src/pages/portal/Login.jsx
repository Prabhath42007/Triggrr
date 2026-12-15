import { useState } from "react";
import { Navigate } from "react-router-dom";
import { usePortalAuth } from "@/context/PortalAuthContext";
import PortalIcon from "@/components/portal/PortalIcon";

export default function PortalLogin() {
  const { session, configured, signIn, resetPassword } = usePortalAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  if (session) return <Navigate to="/portal" replace />;

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    const result = await signIn(email.trim(), password);
    setBusy(false);
    if (result.error) setError("Sign-in failed. Check your email and password.");
  }

  async function handleReset() {
    setError("");
    setNotice("");
    if (!email.trim()) {
      setError("Enter your email address first.");
      return;
    }
    setBusy(true);
    const result = await resetPassword(email.trim());
    setBusy(false);
    if (result.error) setError(result.error.message);
    else setNotice("If an account exists for this email, a password reset link has been sent.");
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#090918] px-4 py-12 text-white">
      <div className="pointer-events-none absolute -left-40 top-0 h-[500px] w-[500px] rounded-full bg-purple-700/20 blur-[130px]" />
      <div className="pointer-events-none absolute -bottom-40 right-0 h-[450px] w-[450px] rounded-full bg-cyan-500/10 blur-[130px]" />
      <div className="relative w-full max-w-[440px]">
        <a href="/" className="mb-9 flex items-center justify-center gap-3">
          <span className="text-purple-light drop-shadow-[0_0_14px_rgba(124,58,237,.7)]"><PortalIcon name="bolt" size={35} /></span>
          <span className="text-3xl font-extrabold tracking-tight">Triggrr</span>
        </a>
        <div className="rounded-3xl border border-white/[0.09] bg-[#131329]/90 p-7 shadow-[0_25px_90px_rgba(0,0,0,.45)] backdrop-blur-xl sm:p-9">
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-purple-300">Client workspace</p>
          <h1 className="text-2xl font-bold tracking-tight">Welcome back</h1>
          <p className="mt-2 text-sm leading-6 text-slate-400">Sign in to manage your Triggrr automations and connected applications.</p>

          {!configured && (
            <div className="mt-6 rounded-xl border border-amber-400/25 bg-amber-400/[0.07] p-4 text-sm leading-6 text-amber-100">
              Portal authentication is not configured yet. Add the Supabase project URL and publishable key to the frontend environment before enabling client sign-in.
            </div>
          )}

          {error && <div role="alert" className="mt-5 rounded-xl border border-red-400/20 bg-red-500/10 p-3 text-sm text-red-200">{error}</div>}
          {notice && <div role="status" className="mt-5 rounded-xl border border-emerald-400/20 bg-emerald-500/10 p-3 text-sm text-emerald-200">{notice}</div>}

          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-slate-300">Email address</span>
              <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@company.com" className="w-full rounded-xl border border-white/10 bg-[#0b0b1d] px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-purple-400/70 focus:ring-4 focus:ring-purple-500/10" />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-slate-300">Password</span>
              <input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" className="w-full rounded-xl border border-white/10 bg-[#0b0b1d] px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-purple-400/70 focus:ring-4 focus:ring-purple-500/10" />
            </label>
            <div className="flex justify-end">
              <button type="button" onClick={handleReset} disabled={busy || !configured} className="text-xs font-semibold text-purple-300 transition hover:text-cyan-300 disabled:opacity-40">Forgot password?</button>
            </div>
            <button type="submit" disabled={busy || !configured} className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-700 via-purple-600 to-indigo-600 px-4 py-3.5 text-sm font-bold text-white shadow-[0_8px_28px_rgba(124,58,237,.28)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
              {busy ? "Please wait..." : "Sign in to Triggrr"}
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
