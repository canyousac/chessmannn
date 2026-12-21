import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { toastError } from "@/lib/errors/toast";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  ensureOrganization,
  updateOrganizationName,
  type CurrentOrganization,
} from "@/services/organization/organizations.functions";
import { useServerFn } from "@tanstack/react-start";
import { OrganizationOnboardingDialog } from "@/components/organization/OrganizationOnboardingDialog";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { OrganizationProvider } from "@/hooks/useOrganization";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { useTheme } from "@/hooks/useTheme";
import { useSaveShortcut } from "@/hooks/useSaveShortcut";
import {
  claimAcademyInvites,
  getMyAcademyMembership,
  getMyPasswordChangeRequirement,
  type PasswordChangeRequirement,
} from "@/services/academy/academy.functions";
import {
  initialNavRole,
  isAcademyAdmin,
  minimalWorkspaceNav,
} from "@/services/academy/academy-authorization";
import { loadHomeAcademyRole, loadIsGlobalAdmin } from "@/services/academy/home-academy-role";
import { ForcePasswordChange } from "@/components/academy/ForcePasswordChange";
import { toast } from "sonner";
import { PRODUCT_NAME } from "@/lib/brand";
import { OnboardingTour } from "@/components/onboarding/OnboardingTour";
import { FirstRunOnboarding } from "@/components/onboarding/FirstRunOnboarding";
import { loadFirstRun, type FirstRunState } from "@/lib/onboarding/first-run-store";
import { shouldShowFirstRun } from "@/lib/onboarding/first-run";
import { restoreSession } from "@/lib/auth/restore-session";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const data = await restoreSession(() => supabase.auth.getSession());
    if (!data.session) {
      // Shared entry links (e.g. an online tournament's player link) return
      // to the same page after sign-in.
      throw redirect({ to: "/auth", search: { redirect: location.href } });
    }
    // Resolved before the shell mounts so the first sidebar render already
    // knows whether the user has their own academy (memoized per user),
    // plus the global-administrator flag that gates the Ads nav entry.
    const userId = data.session.user.id;
    const [homeAcademyRole, isGlobalAdmin] = await Promise.all([
      loadHomeAcademyRole(userId),
      loadIsGlobalAdmin(userId),
    ]);
    return { homeAcademyRole, isGlobalAdmin };
    // Arbiters use this same workspace: there is ONE canonical Tournaments and
    // Events UI. What differs is scope and controls, resolved server-side per
    // tournament — never a separate shell or a duplicated page.
  },
  component: AuthLayout,
});

function AuthLayout() {
  const [org, setOrg] = useState<CurrentOrganization | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState<string | null>(null);
  // Naming the organization is recommended but optional; skipping dismisses
  // the prompt for good on this device (Settings shows an orange dot instead).
  const [orgNameSkipped, setOrgNameSkipped] = useState(false);
  useEffect(() => {
    if (userId && window.localStorage.getItem(`cm-org-name-skipped:${userId}`) === "1")
      setOrgNameSkipped(true);
  }, [userId]);
  const skipOrgName = () => {
    if (userId) window.localStorage.setItem(`cm-org-name-skipped:${userId}`, "1");
    setOrgNameSkipped(true);
  };
  // First-time welcome flow; null while unknown so nothing flashes.
  const [firstRun, setFirstRun] = useState<FirstRunState | null>(null);
  const [firstRunDone, setFirstRunDone] = useState(false);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    void loadFirstRun(userId).then((state) => {
      if (live) setFirstRun(state);
    });
    return () => {
      live = false;
    };
  }, [userId]);
  const showFirstRun =
    !firstRunDone &&
    firstRun !== null &&
    shouldShowFirstRun({
      firstRunCompleted: firstRun.completed,
      workspaceTourSeen: firstRun.workspaceTourSeen,
      replayRequested: firstRun.replayRequested,
    });
  const ensure = useServerFn(ensureOrganization);
  const rename = useServerFn(updateOrganizationName);
  const claimInvites = useServerFn(claimAcademyInvites);
  const passwordRequirement = useServerFn(getMyPasswordChangeRequirement);
  const [mustChangePassword, setMustChangePassword] = useState<PasswordChangeRequirement | null>(
    null,
  );
  // Home-academy role resolved in beforeLoad: available on the first render,
  // so staff never see the short menu while the bootstrap finishes.
  const { homeAcademyRole: earlyHomeRole, isGlobalAdmin } = Route.useRouteContext();
  const navigate = Route.useNavigate();
  useTheme();
  useSaveShortcut();

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const { data } = await supabase.auth.getUser();
      if (mounted) {
        setEmail(data.user?.email ?? null);
        setUserId(data.user?.id ?? null);
        const meta = data.user?.user_metadata as { full_name?: string; name?: string } | undefined;
        setDisplayName(meta?.full_name ?? meta?.name ?? null);
      }
      // Materializes any pending Arbiter invite addressed to this account,
      // reusing the normal sign-in flow instead of a separate onboarding.
      try {
        await claimInvites({ data: undefined });
      } catch {
        /* non-fatal: the admin can re-sync from Staff & Arbiters */
      }
      try {
        const result = await ensure({ data: undefined });
        if (mounted) setOrg(result);
      } catch (err) {
        toastError(err, "We couldn't load your organization. Please try again.");
      }
      // Membership-level onboarding gate: resolved from the academy membership
      // this session is actually using, not from a global flag scan.
      try {
        const requirement = await passwordRequirement();
        if (mounted) setMustChangePassword(requirement);
      } catch {
        /* non-fatal: the server still rejects unauthorized work */
      }
    })();
    return () => {
      mounted = false;
    };
  }, [ensure, claimInvites, passwordRequirement]);

  const saveOrganizationName = async (name: string): Promise<boolean> => {
    try {
      const updated = await rename({ data: { name } });
      setOrg(updated);
      toast.success("Organization saved");
      return true;
    } catch (err) {
      toastError(err, "Could not save organization");
      return false;
    }
  };

  // Arbiters stay here, in the canonical workspace. Their navigation is limited
  // to Tournaments; scope and controls come from the permissions the server
  // resolves per tournament. This is presentation only.
  const navRole = initialNavRole(org, earlyHomeRole);
  const isOrbiterMember = minimalWorkspaceNav(navRole ? { role: navRole } : org);
  const forcePassword =
    mustChangePassword?.required === true && mustChangePassword.academyId !== null;

  const organizationName = org?.needsOnboarding ? PRODUCT_NAME : (org?.name ?? PRODUCT_NAME);
  // Convenience only: routes + server functions enforce admin authorization.
  const showAdmin = isAcademyAdmin(navRole);
  if (forcePassword && mustChangePassword?.academyId) {
    return (
      <ForcePasswordChange
        academyId={mustChangePassword.academyId}
        academyName={mustChangePassword.academyName}
        onCompleted={() => setMustChangePassword({ ...mustChangePassword, required: false })}
      />
    );
  }

  return (
    <OrganizationProvider
      organization={org}
      email={email}
      displayName={displayName}
      setOrganization={setOrg}
    >
      <WorkspaceShell
        organizationName={organizationName}
        organizationLogoUrl={org?.logoUrl ?? null}
        showAdmin={showAdmin}
        isOrbiterMember={isOrbiterMember}
        showAds={Boolean(isGlobalAdmin)}
        topRight={<NotificationBell />}
        overlays={
          <>
            {showFirstRun && userId && firstRun && org && (
              <FirstRunOnboarding
                userId={userId}
                role={org.role}
                initial={firstRun}
                onSaveOrganizationName={saveOrganizationName}
                onDone={() => {
                  setFirstRunDone(true);
                  // Refresh so the persona just picked gates the naming prompt.
                  void loadFirstRun(userId).then(setFirstRun);
                }}
              />
            )}
            <OrganizationOnboardingDialog
              open={
                Boolean(org?.needsOnboarding) &&
                !orgNameSkipped &&
                firstRun !== null &&
                // Tournament organizers aren't asked to name an academy/club.
                firstRun.persona !== "organizer" &&
                !showFirstRun
              }
              onSave={async (name) => {
                await saveOrganizationName(name);
              }}
              onSkip={skipOrgName}
            />
            <OnboardingTour
              userId={userId}
              role={org?.role}
              enabled={
                Boolean(org) &&
                firstRun !== null &&
                !showFirstRun &&
                (!org?.needsOnboarding || orgNameSkipped)
              }
            />
          </>
        }
      >
        <Outlet />
      </WorkspaceShell>
    </OrganizationProvider>
  );
}
