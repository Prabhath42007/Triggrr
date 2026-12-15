import { usePortalAuth } from "@/context/PortalAuthContext";

export default function PortalAccount() {
  const { user } = usePortalAuth();
  const name = user?.user_metadata?.full_name || user?.user_metadata?.name || "Client";
  return (
    <div className="space-y-7">
      <div>
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-purple-300">Profile settings</p>
        <h1 className="text-3xl font-extrabold text-white">Account</h1>
        <p className="mt-2 text-sm text-slate-400">Your Triggrr login details.</p>
      </div>
      <section className="max-w-2xl rounded-2xl border border-white/[0.08] bg-[#111126]/90 p-6">
        <div className="flex items-center gap-4">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-600 to-indigo-600 text-lg font-bold text-white">{name.slice(0, 1).toUpperCase()}</span>
          <div><h2 className="font-bold text-white">{name}</h2><p className="mt-1 text-sm text-slate-400">{user?.email || "Email unavailable"}</p></div>
        </div>
        <div className="mt-6 border-t border-white/[0.07] pt-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">User ID</p>
          <p className="mt-2 break-all font-mono text-xs text-slate-300">{user?.id || "Unavailable"}</p>
          <p className="mt-5 text-xs leading-5 text-slate-500">For email changes, account ownership changes or organization access, contact Triggrr support.</p>
        </div>
      </section>
    </div>
  );
}
