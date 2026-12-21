import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { useArtworkThemesEnabled } from "@/lib/features/artwork-themes";
import { watchFaviconColorScheme } from "@/lib/design/tab-status-favicon";

import appCss from "../styles.css?url";
import { RootErrorView } from "@/components/errors/RootErrorView";
import { Toaster } from "@/components/ui/sonner";
import { TourRunner } from "@/components/onboarding/TourRunner";
import { supabase } from "@/integrations/supabase/client";
import { NetworkStatusProvider } from "@/hooks/useNetworkStatus";
import { OfflineBoundary } from "@/components/network/OfflineBoundary";
import { useTheme } from "@/hooks/useTheme";
import { StartupBrandIntro } from "@/components/startup/StartupBrandIntro";
import { BackExitGuard } from "@/components/navigation/BackExitGuard";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <RootErrorView
      error={error}
      onRetry={() => {
        router.invalidate();
        reset();
      }}
    />
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "ChessManager — Chess Tournament Management" },
      {
        name: "description",
        content: "ChessManager runs chess tournaments: pairings, standings, playoffs and results.",
      },
      { name: "author", content: "ChessManager" },
      { property: "og:title", content: "ChessManager — Chess Tournament Management" },
      {
        property: "og:description",
        content: "ChessManager runs chess tournaments: pairings, standings, playoffs and results.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@ChessManager" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700&family=Inter+Tight:wght@400;500;600&family=Montserrat:wght@400;500;600;700&display=swap",
      },
      { rel: "icon", type: "image/svg+xml", sizes: "any", href: "/favicon.svg" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/site.webmanifest" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

// Runs before first paint; mirrors useTheme.ts (key "blitzing.theme",
// values light|dark|system, "dark" class on <html>). Static string only.
const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("blitzing.theme");var d=t==="dark"||((t!=="light")&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);document.documentElement.classList.toggle("light",!d)}catch(e){}})();`;

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  // App-wide: keeps every route (not just Settings) following the OS theme.
  const { setTheme } = useTheme();

  // Keep the plain tab icon in step with live light/dark switches.
  useEffect(() => watchFaviconColorScheme(), []);
  useArtworkThemesEnabled();

  // Press "t" anywhere (outside form fields) to flip light/dark.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "t" && event.key !== "T") return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable)
        return;
      const dark = document.documentElement.classList.contains("dark");
      setTheme(dark ? "light" : "dark");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setTheme]);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      router.invalidate();
      if (event !== "SIGNED_OUT") queryClient.invalidateQueries();
    });
    return () => data.subscription.unsubscribe();
  }, [queryClient, router]);

  return (
    <QueryClientProvider client={queryClient}>
      <NetworkStatusProvider>
        <OfflineBoundary>
          {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
          <Outlet />
        </OfflineBoundary>
      </NetworkStatusProvider>
      {/* Mounted once at the root: startup brand intro only, never a page transition. */}
      <StartupBrandIntro />
      <BackExitGuard />
      <TourRunner />
      <Toaster richColors position="top-right" />
    </QueryClientProvider>
  );
}
