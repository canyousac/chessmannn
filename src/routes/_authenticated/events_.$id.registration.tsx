// Event Registration Center (Phase 2) — one organizer workspace for an event
// that contains several tournaments.
//
// It owns NO registration behaviour: every number is aggregated from the
// existing per-tournament registration/payment records, and every action opens
// the existing tournament Registration Center.

import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  CENTER_STACK,
  CenterSection,
  CenterStat,
} from "@/components/registration/center/CenterSection";
import { DIRECTORY_STATUS_LABELS, formatDirectoryAmount } from "@/lib/registration/directory";
import { getEventRegistrationCenter } from "@/services/registration/eventRegistrationCenter.functions";

const DESCRIPTION =
  "Manage registrations, payments and check-in for every tournament of this event from one place.";

export const Route = createFileRoute("/_authenticated/events_/$id/registration")({
  head: () => ({
    meta: [
      { title: "Event Registration Center — ChessManager" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Event Registration Center — ChessManager" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: EventRegistrationCenterPage,
});

function EventRegistrationCenterPage() {
  const { id } = Route.useParams();
  const load = useServerFn(getEventRegistrationCenter);

  const snapshotQuery = useQuery({
    queryKey: ["event-registration-center", id],
    queryFn: () => load({ data: { event_id: id } }),
  });

  if (snapshotQuery.isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (snapshotQuery.error || !snapshotQuery.data) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Event not found</AlertTitle>
        <AlertDescription>
          <Link to="/workspace/tournaments" className="underline">
            Back to Tournaments
          </Link>
        </AlertDescription>
      </Alert>
    );
  }

  const { event, tournaments, totals, recent, submissions } = snapshotQuery.data;
  const primary = tournaments[0];

  return (
    <div className={CENTER_STACK}>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Registration Center</h1>
          <p className="text-muted-foreground type-subheadline">{event.name}</p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Badge variant="secondary">Event {event.status}</Badge>
            <Badge variant={totals.open ? "default" : "secondary"}>
              {totals.open ? "Registration open" : "Registration closed"}
            </Badge>
            <span className="text-muted-foreground type-caption-1">
              {totals.tournaments} tournament(s)
            </span>
          </div>
        </div>

        <div className="bg-card border-border w-full rounded-xl border p-3 sm:w-auto sm:min-w-[19rem]">
          <p className="text-muted-foreground mb-2 text-[0.65rem] font-medium tracking-[0.12em] uppercase">
            Quick actions
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button asChild size="sm" className="col-span-2 sm:col-span-1" disabled={!primary}>
              <Link
                to="/tournaments/$slug/registration"
                params={{ slug: primary?.slug ?? "" }}
                search={{ tab: "inbox" }}
              >
                New entry
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline" disabled={!primary}>
              <Link
                to="/tournaments/$slug/registration"
                params={{ slug: primary?.slug ?? "" }}
                search={{ tab: "payments" }}
              >
                Payments
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline" disabled={!primary}>
              <Link
                to="/tournaments/$slug/registration"
                params={{ slug: primary?.slug ?? "" }}
                search={{ tab: "reports" }}
              >
                Reports
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="col-span-2">
              <Link to="/register/event/$slug" params={{ slug: event.slug }} target="_blank">
                Open public registration
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <CenterStat label="Total registered" value={totals.registrations} />
        <CenterStat label="Pending verification" value={totals.pending} />
        <CenterStat label="Approved" value={totals.approved} />
        <CenterStat label="Waiting list" value={totals.waitlisted} />
        <CenterStat
          label="Fees collected"
          value={formatDirectoryAmount(totals.collected, totals.currency)}
        />
      </div>

      <CenterSection
        title="Tournaments"
        description="Registration-enabled tournaments in this event. Open one to use its Registration Center."
      >
        {tournaments.length === 0 ? (
          <Card>
            <CardContent className="text-muted-foreground p-6 type-subheadline">
              No tournament in this event has a registration form yet.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <table className="hidden w-full type-subheadline md:table">
                <thead className="text-muted-foreground border-border border-b type-caption-1 uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium">Tournament</th>
                    <th className="px-4 py-3 text-left font-medium">Category</th>
                    <th className="px-4 py-3 text-right font-medium">Registrations</th>
                    <th className="px-4 py-3 text-right font-medium">Fee</th>
                    <th className="px-4 py-3 text-right font-medium">Capacity</th>
                    <th className="px-4 py-3 text-left font-medium">Status</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {tournaments.map((row) => (
                    <tr key={row.tournament_id} className="border-border/60 border-b last:border-0">
                      <td className="px-4 py-3 font-medium">{row.name}</td>
                      <td className="text-muted-foreground px-4 py-3">{row.category ?? "—"}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{row.registrations}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatDirectoryAmount(row.entry_fee, row.currency)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{row.capacity ?? "—"}</td>
                      <td className="px-4 py-3">
                        <Badge variant={row.form_status === "published" ? "default" : "secondary"}>
                          {DIRECTORY_STATUS_LABELS[row.form_status]}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button asChild size="sm" variant="outline">
                          <Link
                            to="/tournaments/$slug/registration"
                            params={{ slug: row.slug }}
                            search={{ tab: "payments" }}
                          >
                            View
                          </Link>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <ul className="divide-border divide-y md:hidden">
                {tournaments.map((row) => (
                  <li key={row.tournament_id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <span className="font-medium">{row.name}</span>
                      <Badge variant={row.form_status === "published" ? "default" : "secondary"}>
                        {DIRECTORY_STATUS_LABELS[row.form_status]}
                      </Badge>
                    </div>
                    <p className="text-muted-foreground type-subheadline">
                      {row.category ? `${row.category} · ` : ""}
                      {row.registrations} registration(s) ·{" "}
                      {formatDirectoryAmount(row.entry_fee, row.currency)}
                    </p>
                    <Button asChild size="sm" variant="outline" className="w-full">
                      <Link
                        to="/tournaments/$slug/registration"
                        params={{ slug: row.slug }}
                        search={{ tab: "payments" }}
                      >
                        View
                      </Link>
                    </Button>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </CenterSection>

      <CenterSection
        title="Event registrations"
        description="One submission per player, showing every tournament that submission entered."
      >
        {submissions.length === 0 ? (
          <Card>
            <CardContent className="text-muted-foreground p-6 type-subheadline">
              No event-level registrations yet. Entries made directly on a tournament form appear
              under Recent registrations.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <ul className="divide-border divide-y">
                {submissions.map((submission) => (
                  <li key={submission.parent_registration_id} className="space-y-3 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{submission.full_name}</p>
                        <p className="text-muted-foreground type-caption-1">
                          {submission.entries.map((entry) => entry.tournament_name).join(" · ")} ·{" "}
                          {new Date(submission.submitted_at).toLocaleDateString()}
                        </p>
                      </div>
                      <Badge variant="outline">
                        {submission.entries.length} tournament entr
                        {submission.entries.length === 1 ? "y" : "ies"}
                      </Badge>
                    </div>
                    <ul className="space-y-2">
                      {submission.entries.map((entry) => (
                        <li
                          key={entry.registration_id}
                          className="bg-muted/40 flex flex-wrap items-center justify-between gap-2 rounded-md px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="truncate type-subheadline font-medium">
                              {entry.tournament_name}
                            </p>
                            <p className="text-muted-foreground type-caption-1">
                              {entry.registration_number
                                ? `Registration: ${entry.registration_number}`
                                : "Registration number on approval"}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              variant={
                                entry.payment_status === "approved" ? "default" : "secondary"
                              }
                            >
                              {entry.payment_status
                                ? `Payment ${entry.payment_status}`
                                : "No payment"}
                            </Badge>
                            <Badge variant="outline">{entry.status}</Badge>
                            <Button asChild size="sm" variant="ghost">
                              <Link
                                to="/tournaments/$slug/registration"
                                params={{ slug: entry.tournament_slug }}
                                search={{
                                  tab: "inbox",
                                  ...(entry.registration_number
                                    ? { ref: entry.registration_number }
                                    : {}),
                                }}
                              >
                                Review
                              </Link>
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </CenterSection>

      <CenterSection
        title="Recent registrations"
        description="The latest entries across every tournament in this event."
      >
        {recent.length === 0 ? (
          <Card>
            <CardContent className="text-muted-foreground p-6 type-subheadline">
              No registrations yet.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <ul className="divide-border divide-y">
                {recent.map((row) => (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-4"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{row.full_name}</p>
                      <p className="text-muted-foreground type-caption-1">
                        {row.tournament_name}
                        {row.registration_number ? ` · ${row.registration_number}` : ""} ·{" "}
                        {new Date(row.submitted_at).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={row.payment_status === "approved" ? "default" : "secondary"}>
                        {row.payment_status ? `Payment ${row.payment_status}` : "No payment"}
                      </Badge>
                      <Badge variant="outline">{row.status}</Badge>
                      <Button asChild size="sm" variant="ghost">
                        <Link
                          to="/tournaments/$slug/registration"
                          params={{ slug: row.tournament_slug }}
                          search={{
                            tab: "inbox",
                            ...(row.registration_number ? { ref: row.registration_number } : {}),
                          }}
                        >
                          Review
                        </Link>
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </CenterSection>
    </div>
  );
}
