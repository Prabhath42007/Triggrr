import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { supabase, supabaseConfigured } from "@/lib/supabase";

const PortalAuthContext = createContext(null);

export function PortalAuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return undefined;
    }
    let active = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (!error) setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setLoading(false);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email, password) => {
    if (!supabase) return { error: new Error("Supabase is not configured.") };
    return await supabase.auth.signInWithPassword({ email, password });
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!supabase) return { error: new Error("Supabase is not configured.") };
    return await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: window.location.origin + "/portal",
        queryParams: { prompt: "select_account" },
      },
    });
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return { error: null };
    return await supabase.auth.signOut();
  }, []);

  const resetPassword = useCallback(async (email) => {
    if (!supabase) return { error: new Error("Supabase is not configured.") };
    return await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + "/portal/reset-password",
    });
  }, []);

  const updatePassword = useCallback(async (password) => {
    if (!supabase) return { error: new Error("Supabase is not configured.") };
    return await supabase.auth.updateUser({ password });
  }, []);

  const value = useMemo(() => ({
    session,
    user: session?.user || null,
    loading,
    configured: supabaseConfigured,
    signIn,
    signInWithGoogle,
    signOut,
    resetPassword,
    updatePassword,
  }), [session, loading, signIn, signInWithGoogle, signOut, resetPassword, updatePassword]);

  return <PortalAuthContext.Provider value={value}>{children}</PortalAuthContext.Provider>;
}

export function usePortalAuth() {
  const context = useContext(PortalAuthContext);
  if (!context) throw new Error("usePortalAuth must be used inside PortalAuthProvider.");
  return context;
}
