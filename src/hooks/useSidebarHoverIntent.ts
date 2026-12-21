import { useCallback, useEffect, useRef, useState } from "react";

// Hover intent for the collapsed workspace sidebar rail. The rail opens only
// after the pointer dwells on it, and closes after a short grace period, so
// brushing past the rail never snaps it open or shut.
export const SIDEBAR_HOVER_OPEN_DELAY_MS = 200;
export const SIDEBAR_HOVER_CLOSE_DELAY_MS = 300;

export function useSidebarHoverIntent(collapsed: boolean) {
  const [hoverOpen, setHoverOpen] = useState(false);
  const timers = useRef<{ open?: number; close?: number }>({});

  const clearTimers = useCallback(() => {
    window.clearTimeout(timers.current.open);
    window.clearTimeout(timers.current.close);
    timers.current = {};
  }, []);

  const onHoverEnter = useCallback(() => {
    if (!collapsed || timers.current.open !== undefined) return;
    clearTimers();
    timers.current.open = window.setTimeout(() => {
      setHoverOpen(true);
      timers.current.open = undefined;
    }, SIDEBAR_HOVER_OPEN_DELAY_MS);
  }, [collapsed, clearTimers]);

  const onHoverLeave = useCallback(() => {
    clearTimers();
    timers.current.close = window.setTimeout(() => {
      setHoverOpen(false);
      timers.current.close = undefined;
    }, SIDEBAR_HOVER_CLOSE_DELAY_MS);
  }, [clearTimers]);

  const closeHoverPeek = useCallback(() => {
    clearTimers();
    setHoverOpen(false);
  }, [clearTimers]);

  useEffect(() => clearTimers, [clearTimers]);

  return { hoverOpen, onHoverEnter, onHoverLeave, closeHoverPeek };
}
