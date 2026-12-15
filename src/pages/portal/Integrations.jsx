import { useEffect, useState } from "react";
import { usePortalAuth } from "@/context/PortalAuthContext";
import { portalApiConfigured, portalRequest } from "@/lib/portalApi";
import PortalIcon from "@/components/portal/PortalIcon";

const providers = [
  { id: "google", name: "Google", description: "Connect Google accounts for Gmail, Sheets and Drive." },
  { id: "slack", name: "Slack", description: "Connect a Slack workspace for notifications and escalations." },
];

export default function PortalIntegrations() {
  const { session } = usePortalAuth();
  const [connections, setConnections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!portalApiConfigured) {
      setLoading(false);
      return () => { active = false; };
    }
    portalRequest("/api/v1/integrations", session)
      .then((result) => { if (active) setConnections(result.items || []); })
      .catch((err) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [session]);

  function statusFor(provider) {
    return connections.filter((item) => item.provider === provider);
  }

  return (
    <div className="space-y-7">
      <div>
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-purple-300">Account connections</p>
        <h1 className="text-3xl font-extrabold text-white">Integrations</h1>
        <p className="mt-2 text-sm text-slate-400">Manage the applications your Triggrr automations are allowed to use.</p>
      </div>
      <div className="rounded-2xl border border-cyan-400/15 bg-cyan-400/[0.045] p-4 text-sm leading-6 text-cyan-100/80">
        Each provider has its own authorization screen. Triggrr will request only the permissions required by your service. Connection actions will be enabled after the Google OAuth and n8n credential proof of concept passes.
      </div>
      {error && <p role="alert" className="rounded-xl border border-red-400/20 bg-red-500/10 p-4 text-sm text-red-200">{error}</p>}
      <div className="grid gap-4 xl:grid-cols-2">
        {providers.map((provider) => {
          const linked = statusFor(provider.id);
          const connected = linked.some((item) => item.status === "connected");
          return (
            <article key={provider.id} className="rounded-2xl border border-white/[0.08] bg-[#111126]/90 p-6">
              <div className="flex items-start justify-between gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-600/25 to-cyan-500/10 text-purple-200"><PortalIcon name="integrations" size={24} /></div>
                <span className={"rounded-full px-3 py-1 text-[11px] font-bold " + (connected ? "bg-emerald-500/10 text-emerald-300" : "bg-slate-500/10 text-slate-400")}>{connected ? "Connected" : "Not connected"}</span>
              </div>
              <h2 className="mt-5 text-lg font-bold text-white">{provider.name}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-400">{provider.description}</p>
              {linked.length > 0 && <div className="mt-4 space-y-2">{linked.map((item) => <div key={item.id} className="rounded-lg bg-white/[0.035] px-3 py-2 text-xs text-slate-300">{item.account_email || item.provider} · {item.status}</div>)}</div>}
              <button type="button" disabled className="mt-6 flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm font-semibold text-slate-500" title="Enabled after OAuth proof of concept">
                <PortalIcon name="integrations" size={16} /> Connection setup in progress
              </button>
            </article>
          );
        })}
      </div>
      {loading && <p className="text-xs text-slate-500">Checking saved connections…</p>}
    </div>
  );
}
