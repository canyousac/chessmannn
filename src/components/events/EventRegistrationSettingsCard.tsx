// Event Settings → Registration section.
//
// This card owns NO registration behaviour. It only reports which registration
// forms already exist for this event (the existing organization-level workspace
// read) and links into the existing creation wizard, the existing registration
// workspace, and the existing public registration page.

import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, List, Send, Ticket } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useEventTournaments } from "@/components/registration/builder/useEventTournaments";
import { STATUS_LABELS } from "@/components/registration/workspace/status";
import { publicRegistrationPath } from "@/lib/registration/public-link";
import { toUserMessage } from "@/lib/errors/user-error";
import { listRegistrationForms } from "@/services/registration/registrationWorkspace.functions";

export function EventRegistrationSettingsCard({ eventId }: { eventId: string }) {
  const formsFn = useServerFn(listRegistrationForms);
  const formsQuery = useQuery({
    queryKey: ["registration-workspace", "forms"],
    queryFn: () => formsFn({ data: undefined }),
  });
  const { tournaments, isLoading: tournamentsLoading } = useEventTournaments(eventId);

  // Only forms that belong to THIS event, addressed by their own id.
  const forms = (formsQuery.data ?? []).filter(
    (row) => row.target_type === "event" && row.target_id === eventId,
  );

  return (
    <section className="ed-card ed-registration" aria-labelledby="ed-registration-title">
      <div className="ed-registration-main">
        <span className="ed-registration-tag">Next step</span>
        <h3 id="ed-registration-title" className="ed-card-title">
          Registration
        </h3>
        {formsQuery.isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-56" />
            <Skeleton className="h-9 w-48" />
          </div>
        ) : formsQuery.error ? (
          <div className="space-y-3">
            <p className="type-subheadline text-destructive">{toUserMessage(formsQuery.error)}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={formsQuery.isFetching}
              onClick={() => void formsQuery.refetch()}
            >
              {formsQuery.isFetching ? "Retrying…" : "Retry"}
            </Button>
          </div>
        ) : forms.length === 0 ? (
          <div className="space-y-3">
            <p className="ed-registration-description">
              No registration form has been created for this event yet.
            </p>
            <Button asChild type="button" className="ed-btn ed-b ed-registration-create">
              <Link to="/registrations/new" search={{ eventId }}>
                Create registration form
              </Link>
            </Button>
          </div>
        ) : (
          <div className="ed-registration-existing">
            <Button asChild type="button" className="ed-btn ed-b ed-registration-create">
              <Link to="/registrations/new" search={{ eventId }}>
                Add another form
              </Link>
            </Button>
            <ul className="divide-y divide-border/70">
              {forms.map((form) => (
                <li
                  key={form.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate type-subheadline font-medium">{form.name}</span>
                      <Badge variant={form.status === "published" ? "default" : "secondary"}>
                        {STATUS_LABELS[form.status]}
                      </Badge>
                    </div>
                    <p className="type-caption-1 text-muted-foreground">
                      {form.tournament_count} tournament{form.tournament_count === 1 ? "" : "s"} ·{" "}
                      {form.registrations} registration{form.registrations === 1 ? "" : "s"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {form.status === "published" ? (
                      <Button asChild type="button" size="sm" variant="outline">
                        <a
                          href={publicRegistrationPath(form.public_token)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open registration
                          <ExternalLink className="ml-1 size-3.5" aria-hidden />
                        </a>
                      </Button>
                    ) : null}
                    <Button asChild type="button" size="sm" variant="outline">
                      <Link to="/registrations/$formId/form" params={{ formId: form.id }}>
                        {form.status === "draft" ? "Continue editing" : "Edit registration"}
                      </Link>
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="ed-registration-summary">
        <dl className="ed-registration-stats">
          <div>
            <dt>
              <span className="ed-ico">
                <Ticket className="size-5" aria-hidden />
              </span>
              Tournaments
            </dt>
            <dd>{tournamentsLoading ? "Loading…" : `${tournaments.length} added`}</dd>
          </div>
          <div>
            <dt>
              <span className="ed-ico">
                <List className="size-5" aria-hidden />
              </span>
              Form
            </dt>
            <dd
              className={
                forms.some((form) => form.status === "published")
                  ? "ed-registration-ready"
                  : undefined
              }
            >
              {formsQuery.isLoading
                ? "Loading…"
                : formsQuery.error
                  ? "Unavailable"
                  : forms.length === 0
                    ? "Not created"
                    : forms.length === 1
                      ? STATUS_LABELS[forms[0]?.status ?? "draft"]
                      : `${forms.length} created`}
            </dd>
          </div>
        </dl>
        <Button asChild type="button" variant="ghost" className="ed-registration-next">
          <Link to="/events/$id" params={{ id: eventId }} search={{ tab: "sections" }}>
            <span className="ed-registration-next-icon">
              <Send className="size-5" aria-hidden />
            </span>
            <span>
              {tournaments.length > 0 ? "Manage tournaments" : "Add tournaments (optional)"}
            </span>
          </Link>
        </Button>
      </div>
    </section>
  );
}
