import { useState } from "react";
import { Link } from "react-router-dom";
import { usePortalAuth } from "@/context/PortalAuthContext";
import PortalIcon from "@/components/portal/PortalIcon";

export default function PortalResetPassword() {
  const { session, loading, configured, updatePassword } = usePortalAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  if (loading) return <div className="flex min-h-screen items-center justify-center bg-[#090918] text-sm text-slate-400">Verifying password reset link…</div>;

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (password.length < 8) return setError("Use at least 8 characters for your password.");
    if (password !== confirm) return setError("The passwords do not match.");
    setBusy(true);
    try {
      const result = await updatePassword(password);
      if (result.error) setError(result.error.message);
      else setMessage("Password updated. You can now use this password for Triggrr email sign-in.");
    } catch (err) {
      setError(err.message || "Could not update your password.");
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
      <div className="relative z-10 w-full max-w-[440px]">
        <Link to="/" title="Go to Triggrr website" className="mb-9 flex items-center justify-center gap-3">
          <img src="/logo.png" alt="Triggrr logo" className="h-12 w-12 rounded-xl object-contain" />
          <span className="text-3xl font-extrabold tracking-tight">Triggrr</span>
        </Link>
        <div className="rounded-3xl border border-white/[0.09] bg-[#131329]/90 p-7 shadow-[0_25px_90px_rgba(0,0,0,.45)] backdrop-blur-xl sm:p-9">
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-purple-300">Account security</p>
          <h1 className="text-2xl font-bold">Set a new password</h1>
          {!configured && <p className="mt-4 rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-3 text-sm text-amber-100">Supabase is not configured.</p>}
          {!session && configured && <p className="mt-4 rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-3 text-sm leading-6 text-amber-100">This reset link is missing or expired. Request a new password reset email from the sign-in page.</p>}
          {error && <p role="alert" className="mt-5 rounded-xl border border-red-400/20 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
          {message && <p role="status" className="mt-5 rounded-xl border border-emerald-400/20 bg-emerald-500/10 p-3 text-sm text-emerald-200">{message}</p>}
          {session && !message && (
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <label className="block">
                <span className="mb-2 block text-sm text-slate-300">New password</span>
                <div className="relative">
                  <input required type={showPassword ? "text" : "password"} minLength={8} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} className="w-full rounded-xl border border-white/10 bg-[#0b0b1d] px-4 py-3 pr-12 text-sm text-white outline-none focus:border-purple-400/70" />
                  <button type="button" onClick={() => setShowPassword((visible) => !visible)} disabled={!password && !confirm} title={showPassword ? "Hide passwords" : "Show passwords"} aria-label={showPassword ? "Hide passwords" : "Show passwords"} className="absolute inset-y-0 right-2 flex w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.06] hover:text-white disabled:opacity-40">
                    <PortalIcon name={showPassword ? "eyeOff" : "eye"} size={19} />
                  </button>
                </div>
              </label>
              <label className="block">
                <span className="mb-2 block text-sm text-slate-300">Confirm password</span>
                <input required type={showPassword ? "text" : "password"} minLength={8} autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} className="w-full rounded-xl border border-white/10 bg-[#0b0b1d] px-4 py-3 text-sm text-white outline-none focus:border-purple-400/70" />
              </label>
              <p className="text-xs leading-5 text-slate-500">Use at least 8 characters. You can use this password to sign in without Google.</p>
              <button disabled={busy || !configured} title="Save your new Triggrr password" className="w-full rounded-xl bg-gradient-to-r from-violet-700 to-purple-600 px-4 py-3.5 text-sm font-bold text-white disabled:opacity-50">{busy ? "Updating…" : "Update password"}</button>
            </form>
          )}
          {message && <Link to="/portal/login" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-purple-300 hover:text-cyan-300">Return to sign in <PortalIcon name="arrow" size={16} /></Link>}
          {!session && <Link to="/portal/login" className="mt-5 inline-flex text-sm font-semibold text-purple-300 hover:text-cyan-300">Back to sign in</Link>}
        </div>
      </div>
    </div>
  );
}
