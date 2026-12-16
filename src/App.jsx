/**
 * Public marketing site and authenticated client portal.
 * The portal has a separate layout from the public site.
 */
import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Routes, Route, Outlet, useLocation, Navigate } from "react-router-dom";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import WhatsAppButton from "@/components/WhatsAppButton";
import { SkeletonPage } from "@/components/Skeleton";
import { PortalAuthProvider, usePortalAuth } from "@/context/PortalAuthContext";
import PortalShell from "@/components/portal/PortalShell";

const Home = lazy(() => import("@/pages/Home"));
const Services = lazy(() => import("@/pages/Services"));
const Contact = lazy(() => import("@/pages/Contact"));
const NotFound = lazy(() => import("@/pages/NotFound"));
const PortalLogin = lazy(() => import("@/pages/portal/Login"));
const PortalResetPassword = lazy(() => import("@/pages/portal/ResetPassword"));
const PortalDashboard = lazy(() => import("@/pages/portal/Dashboard"));
const PortalServices = lazy(() => import("@/pages/portal/Services"));
const PortalIntegrations = lazy(() => import("@/pages/portal/Integrations"));
const PortalUsage = lazy(() => import("@/pages/portal/Usage"));
const PortalAccount = lazy(() => import("@/pages/portal/Account"));

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [pathname]);
  return null;
}

function GA4Tracker() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (typeof window.gtag === "function") window.gtag("event", "page_view", { page_path: pathname });
  }, [pathname]);
  return null;
}

function MarketingLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-bg-primary text-text-primary">
      <Navbar />
      <main className="flex-1"><Outlet /></main>
      <Footer />
      <WhatsAppButton />
    </div>
  );
}

function RequirePortalAuth({ children }) {
  const { loading, session } = usePortalAuth();
  const location = useLocation();
  if (loading) return <div className="flex min-h-screen items-center justify-center bg-[#090918] text-sm text-slate-400">Loading your secure workspace…</div>;
  if (!session) return <Navigate to="/portal/login" replace state={{ from: location }} />;
  return children;
}

function PortalAuthRoute({ children }) {
  return <PortalAuthProvider>{children}</PortalAuthProvider>;
}

function PortalLayoutRoute() {
  return (
    <PortalAuthProvider>
      <RequirePortalAuth><PortalShell /></RequirePortalAuth>
    </PortalAuthProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <GA4Tracker />
      <Suspense fallback={<SkeletonPage />}>
        <Routes>
          <Route element={<MarketingLayout />}>
            <Route index element={<Home />} />
            <Route path="services" element={<Services />} />
            <Route path="get-started" element={<Contact />} />
          </Route>
          <Route path="/portal/login" element={<PortalAuthRoute><PortalLogin /></PortalAuthRoute>} />
          <Route path="/portal/reset-password" element={<PortalAuthRoute><PortalResetPassword /></PortalAuthRoute>} />
          <Route path="/portal" element={<PortalLayoutRoute />}>
            <Route index element={<PortalDashboard />} />
            <Route path="services" element={<PortalServices />} />
            <Route path="integrations" element={<PortalIntegrations />} />
            <Route path="usage" element={<PortalUsage />} />
            <Route path="account" element={<PortalAccount />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
