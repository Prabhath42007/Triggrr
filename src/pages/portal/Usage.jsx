import { useEffect, useState } from "react";
import { usePortalAuth } from "@/context/PortalAuthContext";
import { portalApiConfigured, portalRequest } from "@/lib/portalApi";

export default function PortalUsage() {
  const { session } = usePortalAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!portalApiConfigured) {
      setLoading(false);
      return () => { active = false; };
    }
    portalRequest("/api/v1/usage", session)
      .then((result) => { if (active) setItems(result.items || []); })
      .catch((err) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [session]);

  return (
    <div className="space-y-7">
      <div>
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-purple-300">Execution tracking</p>
        <h1 className="text-3xl font-extrabold text-white">Usage</h1>
        <p className="mt-2 text-sm text-slate-400">See how your active automations consume their allocated usage.</p>
      </div>
      {!portalApiConfigured && <p className="rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-4 text-sm text-amber-100">Configure the API URL to load live usage.</p>}
      {error && <p role="alert" className="rounded-xl border border-red-400/20 bg-red-500/10 p-4 text-sm text-red-200">{error}</p>}
      {loading ? <div className="skeleton h-40 rounded-2xl" /> : items.length ? (
        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111126]/90">
          <div className="grid grid-cols-[1fr_auto_auto] gap-4 border-b border-white/[0.07] px-5 py-4 text-[11px] font-bold uppercase tracking-wider text-slate-500"><span>Service</span><span>Used</span><span>Limit</span></div>
          {items.map((item) => <div key={item.id} className="grid grid-cols-[1fr_auto_auto] gap-4 border-b border-white/[0.05] px-5 py-4 text-sm last:border-0"><span className="text-slate-200">{item.service?.name || "Automation service"}</span><span className="text-slate-300">{item.usage_count || 0}</span><span className="text-slate-400">{item.usage_limit == null ? "Unlimited" : item.usage_limit}</span></div>)}
        </div>
      ) : !error && <div className="rounded-2xl border border-dashed border-white/10 px-6 py-12 text-center"><h2 className="font-semibold text-white">No usage recorded yet</h2><p className="mt-2 text-sm text-slate-500">Usage appears after an automation execution has been authorized and recorded.</p></div>}
    </div>
  );
}
