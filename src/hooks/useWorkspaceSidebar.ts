import { useCallback, useEffect, useState } from "react";

export const SIDEBAR_MIN_WIDTH = 200;
export const SIDEBAR_MAX_WIDTH = 400;
export const SIDEBAR_DEFAULT_WIDTH = 240;
export const SIDEBAR_COLLAPSED_WIDTH = 52;

const WIDTH_KEY = "blitzing.sidebar.width";
const COLLAPSED_KEY = "blitzing.sidebar.collapsed";

export function clampSidebarWidth(width: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(width)));
}

/**
 * Persisted workspace sidebar state (width + collapsed). Reads localStorage
 * after hydration so SSR and the first client render match.
 */
export function useWorkspaceSidebar() {
  const [width, setWidthState] = useState(SIDEBAR_DEFAULT_WIDTH);
  const [collapsed, setCollapsedState] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const storedWidth = window.localStorage.getItem(WIDTH_KEY);
      if (storedWidth) setWidthState(clampSidebarWidth(Number(storedWidth)));
      setCollapsedState(window.localStorage.getItem(COLLAPSED_KEY) === "true");
    } catch {
      /* storage unavailable — keep defaults */
    }
    setHydrated(true);
  }, []);

  const setWidth = useCallback((next: number) => {
    const value = clampSidebarWidth(next);
    setWidthState(value);
    try {
      window.localStorage.setItem(WIDTH_KEY, String(value));
    } catch {
      /* ignore */
    }
  }, []);

  const setCollapsed = useCallback((next: boolean) => {
    setCollapsedState(next);
    try {
      window.localStorage.setItem(COLLAPSED_KEY, String(next));
    } catch {
      /* ignore */
    }
  }, []);

  const toggleCollapsed = useCallback(() => setCollapsed(!collapsed), [collapsed, setCollapsed]);

  const resetWidth = useCallback(() => setWidth(SIDEBAR_DEFAULT_WIDTH), [setWidth]);

  return { width, collapsed, hydrated, setWidth, setCollapsed, toggleCollapsed, resetWidth };
}
