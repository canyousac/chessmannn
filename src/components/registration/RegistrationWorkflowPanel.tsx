// Phase 2.6 — the tournament-level Registration workflow surface.
//
// Makes the whole organizer flow visible from the tournament page:
// build → publish → share link → collect → review → ready for pairings.
// No engine logic lives here; state comes from `useTournamentRegistration`.

import { Link } from "@tanstack/react-router";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { PublicRegistrationLink } from "./PublicRegistrationLink";
import type { TournamentRegistrationState } from "@/hooks/useTournamentRegistration";

const STATUS_LABELS = { draft: "Draft", published: "Published", closed: "Closed" } as const;

export interface RegistrationWorkflowPanelProps {
  slug: string;
  registration: TournamentRegistrationState;
  /** Paid tournaments queue on payment verification, not registration review. */
  paymentFirst?: boolean;
  paymentQueueCount?: number;
}

export function RegistrationWorkflowPanel({
  slug,
  registration,
  paymentFirst = false,
  paymentQueueCount = 0,
}: RegistrationWorkflowPanelProps) {
  const { status, counts, publicToken, hasForm } = registration;

  const steps = [
    { label: "Build the form", done: hasForm },
    { label: "Publish the form", done: status === "published" || status === "closed" },
    { label: "Share the public link", done: Boolean(publicToken) && status === "published" },
    { label: "Players register", done: counts.total > 0 },
    { label: "Review in Registrations", done: counts.approved > 0 },
    { label: "Ready for pairings", done: counts.approved > 0 && counts.pending === 0 },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2">
              Registration
              <Badge variant={status === "published" ? "default" : "secondary"}>
                {STATUS_LABELS[status]}
              </Badge>
            </CardTitle>
            <CardDescription>
              {hasForm
                ? registration.formName
                : "No registration form yet — start from a template in the form builder."}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild className="min-h-11">
              <Link
                to="/tournaments/$slug/registration"
                params={{ slug }}
                search={{ tab: "payments" as const }}
              >
                {hasForm ? "Registration Center" : "Create form"}
              </Link>
            </Button>
            {paymentFirst ? (
              <Button asChild variant="outline" className="min-h-11">
                <Link
                  to="/tournaments/$slug/registration"
                  params={{ slug }}
                  search={{ tab: "payments" as const }}
                >
                  Payments
                  {paymentQueueCount > 0 ? ` (${paymentQueueCount})` : ""}
                </Link>
              </Button>
            ) : (
              <Button asChild variant="outline" className="min-h-11">
                <Link
                  to="/tournaments/$slug/registration"
                  params={{ slug }}
                  search={{ tab: "inbox" as const }}
                >
                  Registrations
                  {counts.pending > 0 ? ` (${counts.pending})` : ""}
                </Link>
              </Button>
            )}
            <Button asChild variant="outline" className="min-h-11">
              <Link
                to="/tournaments/$slug/registration"
                params={{ slug }}
                search={{ tab: "reports" as const }}
              >
                Reports
              </Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <Stat label="Submitted" value={counts.total} />
            <Stat label="Awaiting review" value={counts.pending} />
            <Stat label="Approved" value={counts.approved} />
            <Stat label="Waiting list" value={counts.waitlisted} />
          </div>

          <div className="space-y-3 rounded border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="type-subheadline font-medium">Registration open</div>
                <div className="text-muted-foreground type-caption-1">
                  {hasForm
                    ? "Closing the form stops new public submissions; existing entries are kept."
                    : "Publish a form from the builder to open registration."}
                </div>
              </div>
              <Switch
                checked={registration.enabled}
                disabled={!hasForm || status === "draft" || registration.toggling}
                onCheckedChange={(next) => registration.setEnabled(next)}
                aria-label="Registration open"
              />
            </div>
            <PublicRegistrationLink token={publicToken} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="type-callout">Organizer workflow</CardTitle>
          <CardDescription>Every step is reachable from this page.</CardDescription>
        </CardHeader>
        <CardContent>
          <ol className="space-y-2 type-subheadline">
            {steps.map((step, index) => (
              <li key={step.label} className="flex items-center gap-2">
                <span
                  className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full border type-caption-1 ${
                    step.done
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border text-muted-foreground"
                  }`}
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                <span className={step.done ? "" : "text-muted-foreground"}>{step.label}</span>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded border border-border p-3">
      <div className="text-muted-foreground type-caption-1">{label}</div>
      <div className="text-2xl font-semibold">{value}</div>
    </div>
  );
}
