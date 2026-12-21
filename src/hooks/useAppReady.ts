import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

/** Safety valve: startup work never keeps the brand intro up longer than this. */
export const APP_READY_TIMEOUT_MS = 6000;

/**
 * Startup readiness for the app shell: initial route resolved (loaders done,
 * so tenant/academy resolution and first-screen data have run), auth/session
 * state resolved, and fonts ready so the first paint has no layout shift.
 *
 * Non-critical failures never block: every signal is best-effort and a timeout
 * forces readiness regardless.
 */
export function useAppReady(): boolean {
  const routeSettled = useRouterState({
    select: (s) => s.status === "idle" && !s.isLoading,
  });
  const [sessionResolved, setSessionResolved] = useState(false);
  const [fontsResolved, setFontsResolved] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    let mounted = true;
    void supabase.auth
      .getSession()
      .catch(() => null)
      .finally(() => {
        if (mounted) setSessionResolved(true);
      });

    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    if (fonts?.ready) {
      void fonts.ready.then(() => mounted && setFontsResolved(true)).catch(() => undefined);
    } else {
      setFontsResolved(true);
    }

    const timer = window.setTimeout(() => mounted && setTimedOut(true), APP_READY_TIMEOUT_MS);
    return () => {
      mounted = false;
      window.clearTimeout(timer);
    };
  }, []);

  return timedOut || (routeSettled && sessionResolved && fontsResolved);
}
