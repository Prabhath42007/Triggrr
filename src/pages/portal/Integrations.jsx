import { useEffect, useMemo, useState } from "react";
import { usePortalAuth } from "@/context/PortalAuthContext";
import { portalApiConfigured, portalRequest } from "@/lib/portalApi";
import PortalIcon from "@/components/portal/PortalIcon";

const providers = [
  {
    id: "google_sheets",
    name: "Google Sheets",
    description: "Read and append rows in spreadsheets used by your approved automation.",
    permission: "Google Sheets access",
    serviceSlugs: ["lead-management", "product-listing-engine", "price-monitoring", "ai-support-triage"],
  },
  {
    id: "gmail_send",
    name: "Gmail — send",
    description: "Send emails on behalf of your connected Google account.",
    permission: "Send email only. Triggrr does not request inbox-reading permission here.",
    serviceSlugs: ["lead-management", "review-mining"],
  },
  {
    id: "gmail_support",
    name: "Gmail — support inbox",
    description: "Read incoming support messages and send approved replies for AI Customer Support Triage.",
    permission: "Gmail read-only plus send. This is a restricted Google scope and may require verification.",
    serviceSlugs: ["ai-support-triage"],
  },
  {
    id: "slack_chat",
    name: "Slack",
    description: "Send automation alerts and escalation notifications to channels where the Triggrr app is invited.",
    permission: "Send messages as the Triggrr Slack app (chat:write). No channel or user-reading scopes requested.",
    serviceSlugs: ["lead-management", "ai-support-triage", "price-monitoring"],
  },
];

export default function PortalIntegrations() {
  const { session } = usePortalAuth();
  const [connections, setConnections] = useState([]);
  const [services, setServices] = useState([]);
  const [selected, setSelected] = useState({});
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState("");
  const [disconnecting, setDisconnecting] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadData() {
    if (!portalApiConfigured || !session) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const [integrationResult, serviceResult] = await Promise.all([
        portalRequest("/api/v1/integrations", session),
        portalRequest("/api/v1/services", session),
      ]);
      setConnections(integrationResult.items || []);
      setServices(serviceResult.items || []);
    } catch (err) {
      setError(err.message || "Unable to load integrations.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
    const params = new URLSearchParams(window.location.search);
    if (params.get("oauth") === "connected") setNotice("Google account connected successfully.");
    if (params.get("oauth") === "error") setError("Google connection was not completed. Try again or contact support.");
    if (params.has("oauth")) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, [session]);

  const activeServices = useMemo(
    () => services.filter((item) =>
      ["active", "trialing"].includes(item.status) &&
      (!item.trial_ends_at || new Date(item.trial_ends_at).getTime() > Date.now())
    ),
    [services],
  );

  function matchingService(provider) {
    return activeServices.filter((item) => provider.serviceSlugs.includes(item.service?.slug));
  }

  function providerConnections(providerId) {
    return connections.filter((item) => item.provider === providerId);
  }

  async function disconnect(connection) {
    if (!window.confirm("Disconnect this Google account from Triggrr? Active workflows using it will fail until reconnected.")) return;
    setError("");
    setNotice("");
    setDisconnecting(connection.id);
    try {
      const result = await portalRequest("/api/v1/integrations/" + connection.id, session, {
        method: "DELETE",
      });
      setNotice(result.message || "Google account disconnected.");
      await loadData();
    } catch (err) {
      setError(err.message || "Could not disconnect this account.");
    } finally {
      setDisconnecting("");
    }
  }

  async function connect(provider) {
    const serviceSlug = selected[provider.id];
    if (!serviceSlug) {
      setError("Choose an active service before connecting this application.");
      return;
    }
    setError("");
    setNotice("");
    setConnecting(provider.id);
    try {
      const oauthPath = provider.id === "slack_chat"
        ? "/api/v1/oauth/slack/start"
        : "/api/v1/oauth/google/start";
      const result = await portalRequest(oauthPath, session, {
        method: "POST",
        body: JSON.stringify({
          integration_kind: provider.id,
          service_slug: serviceSlug,
        }),
      });
      if (!result.authorization_url) throw new Error("The authorization URL was not returned.");
      window.location.assign(result.authorization_url);
    } catch (err) {
      setError(err.message || "Could not start Google authorization.");
      setConnecting("");
    }
  }

  return (
    <div className="space-y-7">
      <div>
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-purple-300">Account connections</p>
        <h1 className="text-3xl font-extrabold text-white">Integrations</h1>
        <p className="mt-2 text-sm text-slate-400">Authorize only the Google applications required by your active Triggrr services.</p>
      </div>

      {!portalApiConfigured && <p className="rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-4 text-sm text-amber-100">Configure the FastAPI URL to enable integrations.</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-400/20 bg-emerald-500/10 p-4 text-sm text-emerald-200">{notice}</p>}
      {error && <p role="alert" className="rounded-xl border border-red-400/20 bg-red-500/10 p-4 text-sm text-red-200">{error}</p>}

      <div className="rounded-2xl border border-cyan-400/15 bg-cyan-400/[0.045] p-4 text-sm leading-6 text-cyan-100/80">
        Google sign-in for Triggrr and Google application authorization are separate. Gmail send-only and Gmail support inbox are also separate. The support inbox requests Gmail read-only plus send permission and may require additional Google verification.
      </div>

      {loading ? <div className="grid gap-4 xl:grid-cols-2"><div className="skeleton h-64 rounded-2xl"/><div className="skeleton h-64 rounded-2xl"/></div> : (
        <div className="grid gap-4 xl:grid-cols-2">
          {providers.map((provider) => {
            const permittedServices = matchingService(provider);
            const linked = providerConnections(provider.id);
            const currentSelection = selected[provider.id] || permittedServices[0]?.service?.slug || "";
            return (
              <article key={provider.id} className="rounded-2xl border border-white/[0.08] bg-[#111126]/90 p-6 transition hover:border-purple-400/20">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-600/25 to-cyan-500/10 text-purple-200"><PortalIcon name="integrations" size={24}/></div>
                  {linked.some((item) => item.status === "connected") ?
                    <span className="rounded-full bg-emerald-500/10 px-3 py-1 text-[11px] font-bold text-emerald-300">Connected</span> :
                    <span className="rounded-full bg-slate-500/10 px-3 py-1 text-[11px] font-bold text-slate-400">Not connected</span>}
                </div>
                <h2 className="mt-5 text-lg font-bold text-white">{provider.name}</h2>
                <p className="mt-2 text-sm leading-6 text-slate-400">{provider.description}</p>
                <p className="mt-3 text-xs text-cyan-200/70">Permission: {provider.permission}</p>

                {linked.map((item) => (
                  <div key={item.id} className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-3">
                    <div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-200">{item.account_label || item.account_email || "Connected account"}</p><p className="mt-1 text-[11px] text-slate-500">{item.status === "connected" ? "Authorization active" : "Reconnect required"}</p><p className="mt-1 break-all font-mono text-[9px] text-slate-600">Connection ID: {item.id}</p></div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-semibold uppercase text-slate-500">{item.status}</span>
                      {item.status === "connected" && <button type="button" disabled={Boolean(disconnecting)} onClick={() => disconnect(item)} title={"Disconnect " + (item.account_email || item.account_label || "this account") + " from Triggrr"} className="text-[11px] font-semibold text-red-300 hover:text-red-200 disabled:opacity-40">{disconnecting === item.id ? "Removing…" : "Disconnect"}</button>}
                    </div>
                  </div>
                ))}

                <label className="mt-5 block">
                  <span className="mb-2 block text-xs font-semibold text-slate-400">Use with service</span>
                  <select
                    title="Choose which active Triggrr service will use this application connection"
                    value={currentSelection}
                    disabled={!permittedServices.length || connecting === provider.id}
                    onChange={(event) => setSelected((old) => ({ ...old, [provider.id]: event.target.value }))}
                    className="w-full rounded-xl border border-white/10 bg-[#0b0b1d] px-3 py-3 text-sm text-white outline-none focus:border-purple-400/70 disabled:opacity-50"
                  >
                    {permittedServices.map((item) => <option key={item.id} value={item.service.slug}>{item.service.name}</option>)}
                    {!permittedServices.length && <option value="">No active eligible service</option>}
                  </select>
                </label>
                <button
                  type="button"
                  disabled={!portalApiConfigured || !permittedServices.length || Boolean(connecting)}
                  onClick={() => connect(provider)}
                  title={"Connect " + provider.name + " to the selected Triggrr service"}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-700 to-purple-600 px-4 py-3 text-sm font-bold text-white shadow-[0_7px_24px_rgba(124,58,237,.22)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {connecting === provider.id ? "Redirecting to Google…" : linked.length ? "Connect another account" : "Connect Google"}
                  {!connecting && <PortalIcon name="arrow" size={16}/>}
                </button>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
