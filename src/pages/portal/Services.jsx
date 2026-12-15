import { useEffect, useState } from "react";
import { usePortalAuth } from "@/context/PortalAuthContext";
import { portalApiConfigured, portalRequest } from "@/lib/portalApi";
import PortalIcon from "@/components/portal/PortalIcon";

export default function PortalServices() {
  const { session } = usePortalAuth();
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!portalApiConfigured) {
      setLoading(false);
      return () => { active = false; };
    }
    portalRequest("/api/v1/services", session)
      .then((result) => { if (active) setServices(result.items || []); })
      .catch((err) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [session]);

  return (
    <div className="space-y-7">
      <div>
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-purple-300">Your automations</p>
        <h1 className="text-3xl font-extrabold text-white">My Services</h1>
        <p className="mt-2 text-sm text-slate-400">Review your active services, access status and usage limits.</p>
      </div>
      {!portalApiConfigured && <p className="rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-4 text-sm text-amber-100">Configure VITE_API_BASE_URL to load live service data.</p>}
      {error && <p role="alert" className="rounded-xl border border-red-400/20 bg-red-500/10 p-4 text-sm text-red-200">{error}</p>}
      {loading ? <div className="grid gap-4 md:grid-cols-2"><div className="skeleton h-44 rounded-2xl" /><div className="skeleton h-44 rounded-2xl" /></div> : services.length ? (
        <div className="grid gap-4 xl:grid-cols-2">
          {services.map((item) => {
            const used = Number(item.usage_count || 0);
            const limit = item.usage_limit == null ? null : Number(item.usage_limit);
            const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
            return (
              <article key={item.id} className="rounded-2xl border border-white/[0.08] bg-[#111126]/90 p-6 transition hover:border-purple-400/30">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-white">{item.service?.name || "Automation service"}</h2>
                    <p className="mt-2 text-sm leading-6 text-slate-400">{item.service?.description || "Your configured Triggrr automation."}</p>
                  </div>
                  <span className="rounded-full bg-emerald-500/10 px-3 py-1 text-[11px] font-bold capitalize text-emerald-300">{item.status}</span>
                </div>
                <div className="mt-7 flex items-center justify-between text-xs text-slate-400">
                  <span>Usage</span><span>{limit == null ? used + " executions" : used + " / " + limit + " executions"}</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/[0.08]">
                  <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400" style={{ width: percent + "%" }} />
                </div>
                {item.trial_ends_at && <p className="mt-4 text-xs text-slate-500">Trial ends: {new Date(item.trial_ends_at).toLocaleDateString("en-IN")}</p>}
              </article>
            );
          })}
        </div>
      ) : !error && <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] px-6 py-12 text-center"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-purple-500/10 text-purple-300"><PortalIcon name="services" size={24} /></span><h2 className="mt-4 font-semibold text-white">No services activated yet</h2><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">Once Triggrr activates a service for your organization, its status and usage will appear here.</p></div>}
    </div>
  );
}
