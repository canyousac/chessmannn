import { useEffect } from "react";
import {
  applyStatusFavicon,
  clearStatusFavicon,
  renderStatusFavicon,
  watchFaviconColorScheme,
  type TabDisplayStatus,
} from "@/lib/design/tab-status-favicon";

/**
 * Mirrors an already-resolved display status into the browser tab. Renders
 * nothing; unmount (navigating away) restores the normal ChessManager favicon.
 */
export function TabStatusFavicon({ status }: { status: TabDisplayStatus | null | undefined }) {
  useEffect(() => {
    if (!status) {
      clearStatusFavicon();
      return;
    }
    let cancelled = false;
    const draw = () =>
      void renderStatusFavicon(status).then((href) => {
        if (cancelled) return;
        if (href) applyStatusFavicon(status, href);
        else clearStatusFavicon();
      });
    draw();
    const stop = watchFaviconColorScheme(draw);
    return () => {
      cancelled = true;
      stop();
      clearStatusFavicon();
    };
  }, [status]);
  return null;
}
