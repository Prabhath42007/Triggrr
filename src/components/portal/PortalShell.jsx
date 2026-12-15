import { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { usePortalAuth } from "@/context/PortalAuthContext";
import PortalIcon from "./PortalIcon";

const navigation = [
  { label: "Overview", to: "/portal", icon: "dashboard", end: true },
  { label: "My Services", to: "/portal/services", icon: "services" },
  { label: "Integrations", to: "/portal/integrations", icon: "integrations" },
  { label: "Usage", to: "/portal/usage", icon: "usage" },
  { label: "Account", to: "/portal/account", icon: "account" },
];

export default function PortalShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, signOut } = usePortalAuth();
  const navigate = useNavigate();
  const displayName =
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split("@")[0] ||
    "Client";
  const initials = displayName
    .split(/[\\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");

  async function handleSignOut() {
    await signOut();
    navigate("/portal/login", { replace: true });
  }

  return (
    <div className="min-h-screen bg-[#090918] text-white">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-64 right-0 h-[34rem] w-[45rem] rounded-full bg-purple-700/15 blur-[120px]" />
        <div className="absolute bottom-0 left-1/4 h-72 w-72 rounded-full bg-cyan-500/5 blur-[110px]" />
      </div>

      <header className="relative z-30 flex h-16 items-center justify-between border-b border-white/[0.07] bg-[#0c0c20]/90 px-4 backdrop-blur-xl lg:hidden">
        <a href="/portal" className="flex items-center gap-2 text-lg font-bold">
          <span className="text-purple-light"><PortalIcon name="bolt" size={25} /></span>
          Triggrr
        </a>
        <button
          type="button"
          onClick={() => setMobileOpen((value) => !value)}
          className="rounded-xl border border-white/10 p-2 text-slate-300"
          aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={mobileOpen}
        >
          <PortalIcon name={mobileOpen ? "close" : "menu"} />
        </button>
      </header>

      <aside
        className={
          "fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col border-r border-purple-400/10 bg-[#0d0d20]/95 px-4 py-6 backdrop-blur-xl transition-transform duration-300 lg:translate-x-0 " +
          (mobileOpen ? "translate-x-0" : "-translate-x-full")
        }
      >
        <a href="/portal" className="mb-10 flex items-center gap-3 px-3">
          <span className="text-purple-light drop-shadow-[0_0_14px_rgba(124,58,237,.7)]"><PortalIcon name="bolt" size={33} /></span>
          <span className="text-2xl font-extrabold tracking-tight">Triggrr</span>
        </a>

        <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">Workspace</p>
        <nav className="space-y-1">
          {navigation.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                "group flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition-all " +
                (isActive
                  ? "bg-gradient-to-r from-violet-700 to-purple-600 text-white shadow-[0_7px_24px_rgba(124,58,237,.28)]"
                  : "text-slate-400 hover:bg-white/[0.05] hover:text-white")
              }
            >
              <PortalIcon name={item.icon} size={19} />
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto">
          <a
            href="mailto:triggrr.tech@gmail.com?subject=Triggrr%20Client%20Support"
            className="mb-5 flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-slate-400 transition hover:bg-white/[0.05] hover:text-white"
          >
            <PortalIcon name="support" size={19} />
            Support
          </a>

          <div className="rounded-2xl border border-purple-400/15 bg-gradient-to-br from-purple-900/30 to-slate-900/60 p-4">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-purple-500/20 text-purple-300">
              <PortalIcon name="bolt" size={22} />
            </div>
            <p className="text-sm font-semibold text-white">Automate. Grow. Scale.</p>
            <p className="mt-1 text-xs leading-5 text-slate-400">Your automation workspace, in one place.</p>
            <div className="mt-4 h-1 overflow-hidden rounded-full bg-white/10">
              <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-purple-500 to-cyan-400" />
            </div>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            className="mt-5 flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-slate-400 transition hover:bg-red-500/10 hover:text-red-300"
          >
            <PortalIcon name="logout" size={19} />
            Sign out
          </button>
        </div>
      </aside>

      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation overlay"
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
        />
      )}

      <main className="relative z-10 min-h-screen lg:pl-[248px]">
        <div className="mx-auto max-w-[1600px] px-4 py-7 sm:px-6 lg:px-9 lg:py-9">
          <div className="mb-8 hidden items-center justify-end lg:flex">
            <div className="flex items-center gap-3 rounded-full border border-white/[0.08] bg-white/[0.035] py-2 pl-2 pr-4">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-purple-600 to-indigo-500 text-xs font-bold">
                {initials || "C"}
              </span>
              <span className="max-w-[180px] truncate text-sm font-semibold text-slate-200">{displayName}</span>
              <span className="text-xs text-slate-500">{user?.email || ""}</span>
            </div>
          </div>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
