import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { attachStaleChunkRecovery } from "./lib/errors/stale-chunk";
import { attachCardViewTransitions, attachNavigationScroll } from "./lib/events/view-transitions";
import { RoutePendingSkeleton } from "./components/common/RoutePendingSkeleton";
import { retryRead } from "./lib/errors/query-retry";

/**
 * Stale-chunk recovery. An already-open tab keeps the module graph it loaded
 * with; after a redeploy or a dev-server restart the lazily imported piece of a
 * route is gone, the import rejects, and the screen goes blank with nothing to
 * click. The shared helper covers Vite's preload failure, the plain load error
 * and the promise rejection; its cooldown means a genuinely broken build
 * reloads once and then stops rather than looping.
 */
const detachRecovery = attachStaleChunkRecovery();
if (import.meta.hot) import.meta.hot.dispose(detachRecovery);
const detachCardTransitions = attachCardViewTransitions();
if (import.meta.hot) import.meta.hot.dispose(detachCardTransitions);

export const getRouter = () => {
  // Cache defaults are deliberately short, not aggressive: a freshly mounted
  // screen reuses data fetched seconds ago (so moving between tabs of the same
  // tournament no longer refires every read), while anything older is still
  // refetched in the background. Mutations keep invalidating explicitly, so
  // tournament / player / registration data is never served stale after a write.
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
        retry: retryRead,
        retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 3000),
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // The workspace <main> is the scroller. Without listing it here the router
    // copies the previous page's scroll entry onto the new page, so a scrolled
    // list opened a tournament already at Players and hid the card morph.
    // Listed elements reset to top on new pages; back/forward still restores.
    scrollToTopSelectors: ['[data-scroll-restoration-id="workspace-main"]'],
    defaultPreloadStaleTime: 0,
    defaultPendingComponent: RoutePendingSkeleton,
    // Card → detail morph (styles in event-tournaments.css, tagging in
    // lib/events/view-transitions.ts). Browsers without support navigate instantly.
    defaultViewTransition: true,
    // Shown only while a loader/chunk is genuinely pending (after the default
    // pendingMs); rejections still flow to the error boundary.
  });

  if (typeof window !== "undefined") attachNavigationScroll(router);

  return router;
};
