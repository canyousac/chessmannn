// Registration Center — the single organizer workspace for registration and
// payments (UI consolidation only).
//
// Tabs: Payments · Registrations · Check-In · Reports · Form Builder · Settings.
// Every panel is an existing component and every read goes through an existing
// service. No workflow, engine, schema or API changed here.

import { createFileRoute, Link, useBlocker } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { RegistrationBuilderPanel } from "@/components/registration/center/RegistrationBuilderPanel";
import { RegistrationPhaseSelect } from "@/components/registration/center/RegistrationPhaseSelect";
import { RegistrationCenterReports } from "@/components/registration/center/RegistrationCenterReports";
import { RegistrationCenterSettings } from "@/components/registration/center/RegistrationCenterSettings";
import { useRegistrationFormEditor } from "@/components/registration/center/useRegistrationFormEditor";
import { SharePublicFormButton } from "@/components/registration/SharePublicFormButton";
import { useEditShareSlug } from "@/components/registration/useEditShareSlug";
import { RegistrationInbox } from "@/components/registration/inbox/RegistrationInbox";
import {
  usePaymentFirst,
  usePaymentQueueCount,
} from "@/components/registration/center/usePaymentFirst";
import { isInboxView, type InboxView } from "@/components/registration/inbox/views";
import { PaymentVerificationInbox } from "@/components/payment/verification/PaymentVerificationInbox";
import { CheckInPanel } from "@/components/checkin/CheckInPanel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  CenterBreadcrumb,
  CenterPanel,
  CenterPill,
  CenterTabBar,
  CenterTitleRow,
} from "@/components/registration/center/CenterShell";
import { useTournamentRegistration } from "@/hooks/useTournamentRegistration";
import { tournamentRegistrationPath } from "@/lib/registration/public-link";
import type { RegistrationFormStatus } from "@/services/registration/registration.types";
import { getTournamentBySlug, type Tournament } from "@/services/tournament/tournaments.functions";

const CENTER_TABS = ["payments", "inbox", "checkin", "reports", "builder", "settings"] as const;
export type RegistrationCenterTab = (typeof CENTER_TABS)[number];

interface CenterSearch {
  tab: RegistrationCenterTab;
  view?: InboxView;
  /** Registration number (or name) carried across tabs so nobody searches twice. */
  ref?: string;
}

const TAB_LABELS: Record<RegistrationCenterTab, string> = {
  inbox: "Registrations",
  payments: "Payments",
  checkin: "Check-In",
  reports: "Reports",
  builder: "Form Builder",
  settings: "Settings",
};

const DESCRIPTION =
  "One workspace for registration and payments: payment verification, registrations, check-in, reports, form builder and settings.";

export const Route = createFileRoute("/_authenticated/tournaments_/$slug/registration")({
  validateSearch: (search: Record<string, unknown>): CenterSearch => {
    const raw = search["tab"];
    const view = search["view"];
    const reference = search["ref"];
    return {
      tab: CENTER_TABS.includes(raw as RegistrationCenterTab)
        ? (raw as RegistrationCenterTab)
        : "payments",
      ...(isInboxView(view) ? { view } : {}),
      ...(typeof reference === "string" && reference !== "" ? { ref: reference } : {}),
    };
  },
  head: ({ params }) => ({
    meta: [
      { title: `Registration Center — ${params.slug} — ChessManager` },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: `Registration Center — ${params.slug} — ChessManager` },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RegistrationCenterPage,
});

function RegistrationCenterPage() {
  const { slug } = Route.useParams();
  const { tab, view, ref: reference } = Route.useSearch();
  const navigate = Route.useNavigate();
  const getT = useServerFn(getTournamentBySlug);
  const qc = useQueryClient();

  // Every read on this page needs the tournament id first. When the row is
  // already in the Tournaments list cache, use it as placeholder data so the
  // form, entries, settings and payment-queue reads can start straight away.
  // The authoritative read still runs and still overwrites it.
  const cachedTournament = qc
    .getQueryData<Tournament[]>(["tournaments"])
    ?.find((row) => row.slug === slug);

  const tournamentQuery = useQuery({
    queryKey: ["tournament", slug],
    queryFn: () => getT({ data: { slug } }),
    ...(cachedTournament ? { placeholderData: cachedTournament } : {}),
  });
  const tournament = tournamentQuery.data;

  const registration = useTournamentRegistration(tournament?.id, tournament?.status);
  const editor = useRegistrationFormEditor(tournament?.id, tournament?.name);
  // Paid tournaments review payments first, so the unread badge belongs on the
  // Payments tab — the primary queue — instead of Registrations.
  const paymentFirst = usePaymentFirst(tournament?.id);
  const paymentQueue = usePaymentQueueCount(tournament?.id);
  // Renaming the link renames the tournament slug, which is in this URL too.
  const linkEdit = useEditShareSlug(
    tournament ? { kind: "tournament", id: tournament.id, slug: tournament.slug } : null,
    (next) => {
      void navigate({
        to: "/tournaments/$slug/registration",
        params: { slug: next },
        search: (previous) => previous,
        replace: true,
      });
    },
  );

  const goTo = (next: RegistrationCenterTab, extra?: { view?: InboxView; ref?: string }) => {
    void navigate({
      search: {
        tab: next,
        ...(extra?.view ? { view: extra.view } : {}),
        ...(extra?.ref ? { ref: extra.ref } : {}),
      },
      replace: false,
    });
  };

  // Explicit save only — warn before losing unsaved builder/settings edits.
  useBlocker({
    shouldBlockFn: () =>
      editor.dirty ? !window.confirm("You have unsaved changes. Leave without saving?") : false,
  });

  if (tournamentQuery.isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!tournament) {
    return (
      <div className="p-6">
        <Alert variant="destructive">
          <AlertTitle>Tournament not found</AlertTitle>
          <AlertDescription>
            <Link to="/workspace/tournaments" className="underline">
              Back to tournaments
            </Link>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const badgeTab: RegistrationCenterTab = paymentFirst ? "payments" : "inbox";
  const badgeCount = paymentFirst ? paymentQueue : registration.counts.pending;

  // Phase changes use the existing lifecycle mutations only:
  //   draft   → published : publish the current form definition
  //   closed  → published : reopen registrations
  //   *       → closed    : stop new submissions (records are untouched)
  // Returning to draft is not supported by the backend, so it is never offered.
  const changePhase = (next: RegistrationFormStatus) => {
    if (next === editor.status) return;
    if (next === "closed") {
      editor.setFormStatus("closed");
      return;
    }
    if (next === "published") {
      if (editor.status === "closed") editor.setFormStatus("published");
      else editor.publish();
    }
  };

  const publishBlocked = !editor.validation.ok || editor.publishing;

  return (
    <div className="reg-center space-y-4">
      {/* Breadcrumb trail: Tournaments › tournament › registration phase pill. */}
      <CenterBreadcrumb
        items={[
          <Link key="tournaments" to="/workspace/tournaments" className="hover:text-foreground">
            Tournaments
          </Link>,
          <Link
            key="tournament"
            to="/tournaments/$slug"
            params={{ slug }}
            className="hover:text-foreground"
          >
            {tournament.name}
          </Link>,
        ]}
        trailing={
          <RegistrationPhaseSelect
            status={editor.status}
            changingStatus={editor.togglingStatus || editor.publishing}
            disabledPhases={["draft"]}
            onStatusChange={changePhase}
            variant="pill"
          />
        }
      />

      <CenterTitleRow
        title="Registration center"
        description="Manage player registrations, payments, verification and capacity."
        meta={
          <>
            {editor.version !== null ? <span>v{editor.version}</span> : null}
            {editor.dirty ? <CenterPill tone="warning">Unsaved changes</CenterPill> : null}
          </>
        }
        actions={
          <>
            {editor.status === "draft" ? (
              <Button
                type="button"
                size="sm"
                className="h-8 px-3.5 type-footnote"
                disabled={publishBlocked}
                title={
                  editor.validation.ok ? undefined : "Fix the listed problems before publishing"
                }
                onClick={editor.publish}
              >
                {editor.publishing ? "Publishing…" : "Publish"}
              </Button>
            ) : null}

            {/* Closing registrations happens through the Phase selector, so the
                only direct action here is Republish. */}
            {editor.status === "published" ? (
              <Button
                type="button"
                size="sm"
                className="h-8 px-3.5 type-footnote"
                disabled={publishBlocked}
                title={
                  editor.validation.ok ? undefined : "Fix the listed problems before publishing"
                }
                onClick={editor.publish}
              >
                {editor.publishing ? "Publishing…" : "Republish"}
              </Button>
            ) : null}

            {editor.status === "closed" ? (
              <Button
                type="button"
                size="sm"
                className="h-8 px-3.5 type-footnote"
                disabled={editor.togglingStatus}
                onClick={() => editor.setFormStatus("published")}
              >
                Reopen
              </Button>
            ) : null}

            {/* Contextual only: appears while there are unsaved builder /
                settings edits, never as a permanent top-level action. */}
            {editor.dirty ? (
              <Button
                data-save-shortcut
                type="button"
                size="sm"
                variant="outline"
                className="h-8 px-3.5 type-footnote"
                disabled={editor.saving}
                onClick={editor.save}
              >
                {editor.saving ? "Saving…" : "Save draft"}
              </Button>
            ) : null}

            {registration.publicToken ? (
              <SharePublicFormButton
                path={tournamentRegistrationPath(slug)}
                linkEdit={linkEdit}
                status={editor.status}
                onStatusChange={editor.setFormStatus}
                pending={editor.togglingStatus}
              />
            ) : (
              <Button type="button" size="sm" variant="outline" disabled>
                Share public form
              </Button>
            )}
          </>
        }
      />

      <CenterTabBar<RegistrationCenterTab>
        label="Registration center sections"
        value={tab}
        tabs={CENTER_TABS.map((value) => ({
          value,
          label: TAB_LABELS[value],
          ...(badgeTab === value && badgeCount > 0 ? { count: badgeCount } : {}),
        }))}
        onChange={(next) => goTo(next)}
      />

      <CenterPanel>
        {tab === "inbox" ? (
          <RegistrationInbox
            tournamentId={tournament.id}
            {...(view ? { initialView: view } : {})}
            {...(reference ? { initialQuery: reference } : {})}
            onOpenPayment={(nextRef) => goTo("payments", { ref: nextRef })}
          />
        ) : null}

        {tab === "payments" ? (
          <PaymentVerificationInbox
            tournamentId={tournament.id}
            {...(reference ? { initialQuery: reference } : {})}
            onOpenRegistration={(nextRef) => goTo("inbox", { ref: nextRef, view: "all" })}
          />
        ) : null}

        {tab === "checkin" ? (
          <CheckInPanel
            tournamentId={tournament.id}
            tournamentName={tournament.name}
            round={tournament.current_round}
            date={tournament.start_date ?? null}
            tournamentStatus={tournament.status}
          />
        ) : null}

        {tab === "reports" ? <RegistrationCenterReports tournamentId={tournament.id} /> : null}

        {tab === "builder" ? (
          <RegistrationBuilderPanel
            editor={editor}
            onOpenPaymentSettings={() => goTo("settings")}
          />
        ) : null}

        {tab === "settings" ? (
          <RegistrationCenterSettings tournamentId={tournament.id} editor={editor} />
        ) : null}
      </CenterPanel>
    </div>
  );
}
