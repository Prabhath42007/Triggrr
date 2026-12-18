import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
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
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { signOut } = usePortalAuth();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!sidebarOpen) return undefined;
    function handleKeyDown(event) {
      if (event.key === "Escape") setSidebarOpen(false);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [sidebarOpen]);

  async function handleSignOut() {
    await signOut();
    setSidebarOpen(false);
    navigate("/portal/login", { replace: true });
  }

  return (
    <div className="min-h-screen bg-[#090918] text-white">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-64 right-0 h-[34rem] w-[45rem] rounded-full bg-purple-700/15 blur-[120px]" />
        <div className="absolute bottom-0 left-1/4 h-72 w-72 rounded-full bg-cyan-500/5 blur-[110px]" />
      </div>

      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-white/[0.07] bg-[#0c0c20]/85 px-4 backdrop-blur-xl sm:px-6">
        <Link to="/portal" title="Triggrr workspace home" className="flex items-center gap-2.5">
          <img src="/logo.png" alt="Triggrr logo" className="h-9 w-9 rounded-lg object-contain" />
          <span className="text-xl font-extrabold tracking-tight">Triggrr</span>
        </Link>

        <button
          type="button"
          onClick={() => setSidebarOpen((open) => !open)}
          title={sidebarOpen ? "Close workspace navigation" : "Open workspace navigation"}
          aria-label={sidebarOpen ? "Close workspace navigation" : "Open workspace navigation"}
          aria-controls="portal-sidebar"
          aria-expanded={sidebarOpen}
          className="flex h-10 w-10 items-center justify-center rounded-full border border-purple-300/25 bg-gradient-to-br from-violet-600 to-indigo-600 text-sm font-extrabold text-white shadow-[0_5px_20px_rgba(124,58,237,.32)] transition hover:scale-105 hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-300"
        >
          T
        </button>
      </header>

      <aside
        id="portal-sidebar"
        aria-label="Workspace navigation"
        aria-hidden={!sidebarOpen}
        className={
          "fixed inset-y-0 left-0 z-50 flex w-[272px] flex-col border-r border-purple-400/10 bg-[#0d0d20]/[0.98] px-4 py-5 shadow-[20px_0_70px_rgba(0,0,0,.45)] backdrop-blur-xl transition-transform duration-300 " +
          (sidebarOpen ? "translate-x-0" : "-translate-x-full")
        }
      >
        <div className="mb-10 flex items-center justify-between px-2">
          <Link to="/portal" onClick={() => setSidebarOpen(false)} title="Triggrr workspace home" tabIndex={sidebarOpen ? 0 : -1} className="flex items-center gap-3">
            <img src="/logo.png" alt="Triggrr logo" className="h-10 w-10 rounded-xl object-contain" />
            <span className="text-2xl font-extrabold tracking-tight">Triggrr</span>
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            title="Close navigation"
            aria-label="Close navigation"
            tabIndex={sidebarOpen ? 0 : -1}
            className="rounded-lg p-2 text-slate-400 transition hover:bg-white/[0.06] hover:text-white"
          >
            <PortalIcon name="close" size={19} />
          </button>
        </div>

        <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">Workspace</p>
        <nav className="space-y-1">
          {navigation.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setSidebarOpen(false)}
              title={item.label}
              tabIndex={sidebarOpen ? 0 : -1}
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
            title="Contact Triggrr support by email"
            tabIndex={sidebarOpen ? 0 : -1}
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
            title="Sign out of your Triggrr account"
            tabIndex={sidebarOpen ? 0 : -1}
            className="mt-5 flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-slate-400 transition hover:bg-red-500/10 hover:text-red-300"
          >
            <PortalIcon name="logout" size={19} />
            Sign out
          </button>
        </div>
      </aside>

      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close workspace navigation"
          title="Close navigation"
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 cursor-default bg-black/60 backdrop-blur-[2px]"
        />
      )}

      <main className="relative z-10 min-h-[calc(100vh-4rem)]">
        <div className="mx-auto max-w-[1600px] px-4 py-7 sm:px-6 lg:px-9 lg:py-9">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
