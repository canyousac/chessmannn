// Shared appearance controls for every public page (results, registration).
//
// One source of truth: a single header toggle that opens a panel with the
// brand at the top, the featured events of the current page, and an
// "Appearance" row with the ThemeSwitch at the bottom. The panel slides in from
// the edge its toggle sits on: leading (left) on mobile, trailing (right) on
// desktop, where the toggle is top-right. The choice persists per browser via
// is no separate header theme switch. The choice persists per browser via
// useTheme (localStorage "blitzing.theme").
//
// This component is rendered by public pages that are also unit-tested without
// a Router or a QueryClientProvider, so it must not use useLocation, useQuery
// or useServerFn: the pathname is read when the panel opens and the featured
// list is fetched with a plain effect.

import { useCallback, useEffect, useState } from "react";

import { ChessManagerLogo } from "@/components/brand/ChessManagerLogo";
import { HamburgerIcon } from "@/components/icons/HamburgerIcon";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ThemeSwitch } from "@/components/public/ThemeSwitch";
import { useTheme } from "@/hooks/useTheme";
import { useIsMobile } from "@/hooks/use-mobile";
import { featuredPublicSource, type FeaturedEvent } from "@/lib/events/featured-events";
import { getPublicFeaturedEvents } from "@/services/events/featuredEvents.functions";
import { PublicFeaturedEventCard } from "@/components/public/PublicFeaturedEventCard";

function useAppearanceToggle() {
  const { theme, setTheme } = useTheme();
  return {
    dark: theme === "dark",
    toggle: (dark: boolean) => setTheme(dark ? "dark" : "light"),
  };
}

// Per-page cache: the list is prefetched on page load so opening the panel is instant.
const featuredCache = new Map<string, Promise<FeaturedEvent[]>>();

function loadFeatured(pathname: string): Promise<FeaturedEvent[]> {
  const source = featuredPublicSource(pathname);
  if (!source) return Promise.resolve([]);
  const cacheKey = `${source.kind}:${source.key}`;
  let pending = featuredCache.get(cacheKey);
  if (!pending) {
    pending = getPublicFeaturedEvents({ data: source })
      .then((items) => {
        // Warm the browser image cache so banners appear with the card.
        for (const item of items) if (item.banner_url) new Image().src = item.banner_url;
        return items;
      })
      .catch(() => {
        featuredCache.delete(cacheKey);
        return [] as FeaturedEvent[];
      });
    featuredCache.set(cacheKey, pending);
  }
  return pending;
}

/** Mobile hamburger / desktop top-right toggle that opens the panel from its own edge. */
export function PublicAppearanceMenuButton({ className }: { className?: string }) {
  const { dark, toggle } = useAppearanceToggle();
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [pathname, setPathname] = useState("");
  const [featured, setFeatured] = useState<FeaturedEvent[]>([]);
  const [loading, setLoading] = useState(false);

  const handleOpenChange = useCallback((next: boolean) => {
    // Capture the page on open: the panel only ever lists the page it is on.
    if (next && typeof window !== "undefined") setPathname(window.location.pathname);
    setOpen(next);
  }, []);

  // Prefetch as soon as the page loads, before the panel is opened.
  useEffect(() => {
    if (typeof window === "undefined") return;
    setPathname(window.location.pathname);
  }, []);

  useEffect(() => {
    if (!pathname) return;
    let active = true;
    setLoading(true);
    loadFeatured(pathname).then((items) => {
      if (!active) return;
      setFeatured(items);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [pathname]);

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Open appearance menu"
          className={`no-print -ml-2 size-10 shrink-0 order-first md:order-last md:ml-auto ${className ?? ""}`}
        >
          <HamburgerIcon />
        </Button>
      </SheetTrigger>
      <SheetContent
        side={isMobile ? "left" : "right"}
        className="flex w-[min(18rem,85vw)] flex-col border-border bg-background p-0"
      >
        {/* Dialog name only; the visible Appearance label sits in the bottom row. */}
        <SheetTitle className="sr-only">Appearance</SheetTitle>
        <div className="border-b border-border px-5 py-5 text-left">
          <ChessManagerLogo className="block h-7 w-auto" />
        </div>
        <nav className="min-h-0 flex-1 overflow-y-auto px-3 py-4" aria-label="Public page menu">
          {loading && featured.length === 0 && featuredPublicSource(pathname) && (
            <div aria-hidden className="px-3">
              <div className="mb-3 h-3 w-28 animate-pulse rounded bg-muted" />
              <div className="rounded-2xl border border-border p-2">
                <div className="aspect-[16/9] w-full animate-pulse rounded-xl bg-muted" />
                <div className="mt-3 h-5 w-2/3 animate-pulse rounded bg-muted" />
                <div className="mt-2 h-4 w-1/3 animate-pulse rounded bg-muted" />
                <div className="mt-3 h-10 w-full animate-pulse rounded-full bg-muted" />
              </div>
            </div>
          )}
          {featured.length > 0 && (
            <>
              <h2 className="px-3 pb-2 text-xs font-medium text-muted-foreground">
                FEATURED EVENTS
              </h2>
              {featured.map((item) => (
                <PublicFeaturedEventCard key={item.id} item={item} />
              ))}
            </>
          )}
        </nav>
        <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-4">
          <span className="text-sm font-medium text-foreground">Appearance</span>
          <ThemeSwitch className="theme-switch-wrap" checked={dark} onCheckedChange={toggle} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
