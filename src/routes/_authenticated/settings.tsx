import { useEffect, useRef } from "react";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  SettingsShell,
  resolveSettingsSection,
  settingsSectionsForRole,
  type SettingsSection,
} from "@/components/settings";
import { useWorkspaceAccess } from "@/hooks/useWorkspaceAccess";
import {
  isLichessCallbackOutcome,
  LICHESS_MESSAGES,
  type LichessCallbackOutcome,
} from "@/lib/lichess/oauth";

export const Route = createFileRoute("/_authenticated/settings")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { section?: SettingsSection; lichess?: LichessCallbackOutcome } => {
    const raw = search["section"];
    const outcome = search["lichess"];
    return {
      ...(raw === undefined ? {} : { section: resolveSettingsSection(raw) }),
      ...(isLichessCallbackOutcome(outcome) ? { lichess: outcome } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "Settings — ChessManager" },
      {
        name: "description",
        content: "Profile, organization identity, appearance and support settings.",
      },
      { property: "og:title", content: "Settings — ChessManager" },
      {
        property: "og:description",
        content: "Profile, organization identity, appearance and support settings.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsPage,
});

/**
 * Route wrapper: owns URL synchronisation only. The Settings UI itself lives in
 * the reusable <SettingsShell /> so future modal/drawer surfaces can reuse it.
 */
function SettingsPage() {
  const router = useRouter();
  const navigate = Route.useNavigate();
  const { section, lichess } = Route.useSearch();

  // The Lichess callback returns here with a coarse outcome only. It is shown
  // once and then removed from the URL, so a refresh does not repeat it.
  const announced = useRef(false);
  useEffect(() => {
    if (!lichess || announced.current) return;
    announced.current = true;
    if (lichess === "connected") toast.success(LICHESS_MESSAGES.connected);
    else if (lichess === "cancelled") toast.message(LICHESS_MESSAGES.cancelled);
    else toast.error(LICHESS_MESSAGES.error);
    void navigate({
      search: (prev) => ({ ...prev, lichess: undefined }),
      replace: true,
      resetScroll: false,
    });
  }, [lichess, navigate]);
  // Arbiters never get Organization identity administration. A direct
  // ?section=organization URL simply resolves back to the first allowed
  // section; the server functions reject the mutations regardless.
  const { access } = useWorkspaceAccess();
  const availableSections = settingsSectionsForRole(access.role);

  const signOut = async () => {
    await supabase.auth.signOut();
    router.navigate({ to: "/auth", replace: true });
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <SettingsShell
        availableSections={availableSections}
        section={resolveSettingsSection(section, availableSections)}
        onSectionChange={(next) =>
          void navigate({ search: { section: next }, replace: true, resetScroll: false })
        }
        onSignOut={signOut}
      />
    </div>
  );
}
