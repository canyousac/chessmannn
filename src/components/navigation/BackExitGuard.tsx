import { useEffect } from "react";
import { toast } from "sonner";

const GUARD_KEY = "__cmExitGuard";
const BASE_KEY = "__cmExitBase";
const WINDOW_MS = 2000;

function isGuard(state: unknown): boolean {
  return !!state && typeof state === "object" && GUARD_KEY in (state as object);
}

/**
 * "Press back again to exit": on the first page of the visit, a sentinel
 * history entry absorbs the first Back press and shows a hint. A second Back
 * within the window leaves the site.
 */
export function BackExitGuard() {
  useEffect(() => {
    const idx = (window.history.state as { __TSR_index?: number } | null)?.__TSR_index;
    if (idx !== undefined && idx !== 0) return;
    if (isGuard(window.history.state)) return;

    // Mark the real first entry so only a Back press that lands exactly on it
    // shows the hint (router redirects/replaces after sign-in never do).
    window.history.replaceState(
      { ...(window.history.state ?? {}), [BASE_KEY]: true },
      "",
      window.location.href,
    );
    const pushGuard = () =>
      window.history.pushState(
        { ...(window.history.state ?? {}), [BASE_KEY]: undefined, [GUARD_KEY]: true },
        "",
        window.location.href,
      );
    pushGuard();

    let armedUntil = 0;
    const onPop = (event: PopStateEvent) => {
      const st = event.state as Record<string, unknown> | null;
      if (isGuard(st) || !st || st[BASE_KEY] !== true) return;
      if (window.location.pathname === "/auth") return;
      if (Date.now() < armedUntil) {
        window.history.back();
        return;
      }
      armedUntil = Date.now() + WINDOW_MS;
      toast("Press back again to exit", { duration: WINDOW_MS });
      pushGuard();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  return null;
}
