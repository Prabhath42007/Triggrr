import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { usePortalAuth } from "@/context/PortalAuthContext";
import { portalApiConfigured, portalRequest } from "@/lib/portalApi";
import PortalIcon from "@/components/portal/PortalIcon";

function formatDate(value) {
  if (!value) return "Not set";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not set";
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

function MetricCard({ label, value, note, icon, tone }) {
  const tones = {
    purple: "from-violet-700/30 to-purple-950/40 border-purple-400/20 text-purple-300",
    cyan: "from-cyan-700/20 to-slate-900/50 border-cyan-400/20 text-cyan-300",
    blue: "from-blue-700/20 to-slate-900/50 border-blue-400/20 text-blue-300",
    green: "from-emerald-700/20 to-slate-900/50 border-emerald-400/20 text-emerald-300",
  };
  return (
    <div className={"relative overflow-hidden rounded-2xl border bg-gradient-to-br p-5 shadow-[0_12px_34px_rgba(0,0,0,.18)] " + (tones[tone] || tones.purple)}>
      <div className="absolute -bottom-12 -right-8 h-32 w-32 rounded-full border border-white/[0.06]" />
      <div className="relative flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-slate-300">{label}</p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-white">{value}</p>
          <p className="mt-2 text-xs text-slate-400">{note}</p>
        </div>
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-black/20"><PortalIcon name={icon} size={22} /></span>
      </div>
    </div>
  );
}

function EmptyPanel({ title, detail, action, to }) {
  return (
    <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] px-5 py-8 text-center">
      <p className="font-semibold text-slate-200">{title}</p>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-500">{detail}</p>
      {action && <Link to={to} className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-purple-300 hover:text-cyan-300">{action}<PortalIcon name="arrow" size={16} /></Link>}
    </div>
  );
}

export default function PortalDashboard() {
  const { session, user } = usePortalAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadDashboard() {
    setLoading(true);
    setError("");
    try {
      const result = await portalRequest("/api/v1/dashboard", session);
      setData(result);
    } catch (err) {
      setError(err.message || "Unable to load the dashboard.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    if (!session || !portalApiConfigured) {
      setLoading(false);
      return () => { active = false; };
    }
    portalRequest("/api/v1/dashboard", session)
      .then((result) => { if (active) setData(result); })
      .catch((err) => { if (active) setError(err.message || "Unable to load the dashboard."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [session]);

  const name = user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email?.split("@")[0] || "there";
  const summary = data?.summary || {};
  const services = data?.services || [];
  const integrations = data?.integrations || [];
  const activity = data?.recent_activity || [];

  return (
    <div className="space-y-7">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-purple-300">Workspace overview</p>
          <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">Welcome back, {name}.</h1>
          <p className="mt-2 text-sm text-slate-400 sm:text-base">Here is the current status of your automation systems.</p>
        </div>
        <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.035] px-4 py-2 text-xs text-slate-400"><span className="h-2 w-2 rounded-full bg-emerald-400" /> Client workspace</span>
      </div>

      {!portalApiConfigured && <div className="rounded-2xl border border-amber-400/20 bg-amber-400/[0.06] p-4 text-sm leading-6 text-amber-100">The dashboard UI is ready. Configure VITE_API_BASE_URL after the FastAPI backend is running to load live service and usage data.</div>}
      {error && <div role="alert" className="flex flex-col justify-between gap-3 rounded-2xl border border-red-400/20 bg-red-500/[0.07] p-4 sm:flex-row sm:items-center"><p className="text-sm text-red-200">{error}</p><button type="button" onClick={loadDashboard} className="inline-flex items-center gap-2 text-sm font-semibold text-red-100"><PortalIcon name="refresh" size={16} /> Retry</button></div>}

      <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
        <MetricCard label="Active services" value={loading ? "…" : summary.active_services ?? "—"} note="Services currently enabled" icon="bolt" tone="purple" />
        <MetricCard label="Total executions" value={loading ? "…" : summary.total_executions ?? "—"} note="Successfully recorded executions" icon="activity" tone="cyan" />
        <MetricCard label="Trial status" value={loading ? "…" : summary.trial_status || "—"} note={summary.trial_ends_at ? "Ends " + formatDate(summary.trial_ends_at) : "No active trial recorded"} icon="clock" tone="blue" />
        <MetricCard label="Connected apps" value={loading ? "…" : summary.connected_integrations ?? "—"} note="Authorized application accounts" icon="integrations" tone="green" />
      </div>

      <div className="grid gap-6 2xl:grid-cols-[1.55fr_0.95fr]">
        <section className="rounded-2xl border border-white/[0.08] bg-[#111126]/90 p-5 shadow-[0_18px_50px_rgba(0,0,0,.2)] sm:p-6">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div><div className="flex items-center gap-3"><span className="text-purple-300"><PortalIcon name="services" size={22} /></span><h2 className="text-lg font-bold text-white">My Services</h2></div><p className="mt-1 text-xs text-slate-500">Manage your automation services and track usage.</p></div>
            <Link to="/portal/services" className="inline-flex items-center gap-1 text-xs font-bold text-purple-300 hover:text-cyan-300">View all <PortalIcon name="arrow" size={15} /></Link>
          </div>
          {loading ? <div className="space-y-3"><div className="skeleton h-24 rounded-xl" /><div className="skeleton h-24 rounded-xl" /></div> : services.length ? (
            <div className="space-y-3">
              {services.slice(0, 3).map((service) => {
                const used = Number(service.usage_count || 0);
                const limit = service.usage_limit == null ? null : Number(service.usage_limit);
                const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
                return (
                  <div key={service.id} className="rounded-xl border border-white/[0.06] bg-white/[0.025] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div><p className="font-semibold text-white">{service.service?.name || "Automation service"}</p><p className="mt-1 text-xs leading-5 text-slate-500">{service.service?.description || "Your Triggrr automation service."}</p></div>
                      <span className={"rounded-full px-3 py-1 text-[11px] font-bold " + (service.status === "active" || service.status === "trialing" ? "bg-emerald-500/10 text-emerald-300" : "bg-slate-500/10 text-slate-400")}>{service.status}</span>
                    </div>
                    <div className="mt-4 flex items-center gap-3"><div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.08]"><div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400" style={{ width: percent + "%" }} /></div><span className="whitespace-nowrap text-[11px] text-slate-400">{limit == null ? used + " executions" : used + " / " + limit}</span></div>
                  </div>
                );
              })}
            </div>
          ) : <EmptyPanel title="No services activated" detail="Your active Triggrr automations will appear here after your account is configured." action="Browse services" to="/services" />}
        </section>

        <section className="rounded-2xl border border-white/[0.08] bg-[#111126]/90 p-5 shadow-[0_18px_50px_rgba(0,0,0,.2)] sm:p-6">
          <div className="mb-5 flex items-center gap-3"><span className="text-purple-300"><PortalIcon name="integrations" size={22} /></span><div><h2 className="text-lg font-bold text-white">Connected applications</h2><p className="mt-1 text-xs text-slate-500">Accounts used by your automations.</p></div></div>
          {loading ? <div className="skeleton h-40 rounded-xl" /> : (
            <div className="space-y-3">
              {integrations.slice(0, 4).map((item) => <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-3"><div className="min-w-0"><p className="text-sm font-semibold capitalize text-slate-200">{item.provider}</p><p className="truncate text-[11px] text-slate-500">{item.account_email || "Account connected"}</p></div><span className={"whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold " + (item.status === "connected" ? "bg-emerald-500/10 text-emerald-300" : "bg-amber-500/10 text-amber-300")}>{item.status}</span></div>)}
              {!integrations.length && <p className="py-5 text-center text-sm text-slate-500">No applications connected yet.</p>}
              <Link to="/portal/integrations" className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-700 to-purple-600 px-4 py-3 text-sm font-bold text-white shadow-[0_7px_24px_rgba(124,58,237,.22)] transition hover:brightness-110"><PortalIcon name="integrations" size={17} /> Manage integrations</Link>
            </div>
          )}
        </section>
      </div>

      <div className="grid gap-6 2xl:grid-cols-[1.55fr_0.95fr]">
        <section className="rounded-2xl border border-white/[0.08] bg-[#111126]/90 p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-3"><span className="text-cyan-300"><PortalIcon name="activity" size={22} /></span><div><h2 className="text-lg font-bold text-white">Recent activity</h2><p className="mt-1 text-xs text-slate-500">Latest recorded workflow events.</p></div></div>
          {loading ? <div className="skeleton h-28 rounded-xl" /> : activity.length ? <div className="divide-y divide-white/[0.06]">{activity.slice(0, 5).map((event) => <div key={event.id} className="flex items-center justify-between gap-4 py-3"><div className="flex min-w-0 items-center gap-3"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-300"><PortalIcon name="check" size={17} /></span><p className="truncate text-sm text-slate-300">{event.event_type || "Automation event"}</p></div><time className="shrink-0 text-[11px] text-slate-500">{formatDate(event.created_at)}</time></div>)}</div> : <p className="py-5 text-center text-sm text-slate-500">Activity will appear here after workflow executions are recorded.</p>}
        </section>
        <section className="relative overflow-hidden rounded-2xl border border-purple-400/20 bg-gradient-to-br from-[#30116b] via-[#241052] to-[#11132d] p-6">
          <div className="pointer-events-none absolute -right-10 -top-12 h-48 w-48 rounded-full border border-purple-300/10" />
          <div className="relative"><span className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-white/10 text-purple-200"><PortalIcon name="clock" size={22} /></span><p className="text-xs font-bold uppercase tracking-[0.18em] text-purple-200">Service access</p><h2 className="mt-2 text-xl font-bold text-white">{summary.trial_status || "Your workspace"}</h2><p className="mt-2 text-sm leading-6 text-purple-100/70">{summary.trial_ends_at ? "Your current trial ends on " + formatDate(summary.trial_ends_at) + "." : "Your service access and plan details are managed by Triggrr."}</p><Link to="/portal/services" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-purple-900 transition hover:bg-purple-100">View services <PortalIcon name="arrow" size={16} /></Link></div>
        </section>
      </div>
    </div>
  );
}
