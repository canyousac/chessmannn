import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import { ArrowLeft, ExternalLink } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DemoQueryProvider } from "@/components/onboarding/DemoQueryProvider";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import {
  WorkspaceModeProvider,
  type WorkspaceModeValue,
} from "@/components/workspace/WorkspaceMode";
import { OrganizationProvider } from "@/hooks/useOrganization";
import { useTheme } from "@/hooks/useTheme";
import { DEMO_TOURNAMENT_SLUG, resolvePublicDemoQuery } from "@/lib/onboarding/demo-tournament";
import type { CurrentOrganization } from "@/services/organization/organizations.functions";

const TITLE = "Live demo — ChessManager";
const DESCRIPTION =
  "Explore a sample chess tournament in the real ChessManager workspace: players, check-in, pairings, results and standings. No sign-up needed.";

// Public, no-login product demo. Same workspace frame and pages as the
// signed-in app; every read resolves from the in-memory sample tournament and
// every write is refused (client QueryClient + server demo guard).
export const Route = createFileRoute("/demo")({
  ssr: false,
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DemoLayout,
});

const DEMO_ORG = {
  id: "00000000-0000-4000-8000-0000000d0f00",
  name: "ChessManager Demo",
  logoUrl: null,
  role: "owner",
  needsOnboarding: false,
} as unknown as CurrentOrganization;

/** Paths a demo visitor may open as-is; everything else needs an account. */
function isOpenPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname.startsWith("/demo") ||
    pathname.startsWith("/t/") ||
    pathname.startsWith("/auth")
  );
}

function DemoLayout() {
  useTheme();
  const navigate = useNavigate();

  const onRestricted = useCallback(
    (section: string) => {
      toast(`${section} is available in your own workspace`, {
        description:
          "The demo shows one sample tournament. Create a free account to use every section.",
        action: {
          label: "Create account",
          onClick: () => void navigate({ to: "/auth", search: { mode: "signup" } }),
        },
      });
    },
    [navigate],
  );

  const mode = useMemo<WorkspaceModeValue>(
    () => ({ demo: true, tournamentsPath: "/demo", onRestricted }),
    [onRestricted],
  );

  // The shared sidebar and bottom nav link to signed-in sections. In the demo
  // "Tournaments" stays inside /demo and other sections explain themselves.
  const interceptNavigation = (event: React.MouseEvent<HTMLDivElement>) => {
    const anchor = (event.target as HTMLElement).closest("a");
    if (!anchor || anchor.target === "_blank") return;
    const href = anchor.getAttribute("href");
    if (!href || href.startsWith("#") || /^https?:/i.test(href)) return;
    const pathname = new URL(href, window.location.origin).pathname;
    if (isOpenPath(pathname)) return;
    event.preventDefault();
    event.stopPropagation();
    if (pathname === "/workspace/tournaments") {
      void navigate({ to: "/demo" });
      return;
    }
    const label = anchor.getAttribute("aria-label") || anchor.textContent?.trim() || "This section";
    onRestricted(label);
  };

  return (
    <WorkspaceModeProvider value={mode}>
      <OrganizationProvider
        organization={DEMO_ORG}
        email="demo@chessmanager.in"
        displayName="Demo organizer"
        setOrganization={() => onRestricted("Organization settings")}
      >
        <DemoQueryProvider resolve={resolvePublicDemoQuery}>
          <WorkspaceShell
            organizationName="ChessManager Demo"
            organizationLogoUrl={null}
            showAdmin={false}
            isOrbiterMember={false}
            onClickCapture={interceptNavigation}
            banner={<DemoBanner />}
          >
            <Outlet />
          </WorkspaceShell>
        </DemoQueryProvider>
      </OrganizationProvider>
    </WorkspaceModeProvider>
  );
}

function DemoBanner() {
  return (
    <div
      role="note"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-card px-3 py-2 sm:px-4"
    >
      <Button variant="ghost" size="sm" asChild>
        <Link to="/">
          <ArrowLeft className="size-4" aria-hidden />
          <span className="max-sm:sr-only">ChessManager</span>
        </Link>
      </Button>
      <p className="min-w-0 flex-1 text-sm text-muted-foreground">
        <span className="font-medium text-foreground">Live demo</span>
        <span className="max-sm:hidden"> · sample data, nothing you change is saved</span>
      </p>
      <Button variant="outline" size="sm" asChild>
        <a href={`/t/${DEMO_TOURNAMENT_SLUG}`} target="_blank" rel="noreferrer">
          <span className="max-sm:hidden">Public page</span>
          <ExternalLink className="size-4" aria-hidden />
          <span className="sm:hidden sr-only">Public page</span>
        </a>
      </Button>
      <Button size="sm" asChild>
        <Link to="/auth" search={{ mode: "signup" }}>
          Create free account
        </Link>
      </Button>
    </div>
  );
}
