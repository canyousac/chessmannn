// Registration form workspace — Settings tab.
//
// Registration settings only: window, capacity, approval, confirmation,
// payment configuration and the branding of this form's public registration
// page. Tournament configuration stays in Tournament settings.

import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import "@/styles/registration-details.css";

import { Button } from "@/components/ui/button";
import { CenterPanel } from "@/components/registration/center/CenterShell";
import { RegistrationCenterSettings } from "@/components/registration/center/RegistrationCenterSettings";
import { EventTournamentSelectionPanel } from "@/components/registration/builder/EventTournamentSelectionPanel";
import { useEventTournaments } from "@/components/registration/builder/useEventTournaments";
import { Skeleton } from "@/components/ui/skeleton";

import { RegistrationBrandingEditor } from "@/components/registration/branding/RegistrationBrandingEditor";
import { useFormEditorContext } from "@/components/registration/workspace/FormEditorContext";
import { useWorkspaceForm } from "@/components/registration/workspace/useWorkspaceForm";
import { useOrganization } from "@/hooks/useOrganization";
import { getEvent } from "@/services/events/events.functions";
import { getTournamentBySlug } from "@/services/tournament/tournaments.functions";
import type { WorkspaceForm } from "@/services/registration/registrationWorkspace.functions";

export const Route = createFileRoute("/_authenticated/registrations/$formId/details")({
  head: () => ({
    meta: [
      { title: "Registration Settings — ChessManager" },
      {
        name: "description",
        content: "Manage registration details and branding for your chess event.",
      },
      { property: "og:title", content: "Registration Settings — ChessManager" },
      {
        property: "og:description",
        content: "Manage registration details and branding for your chess event.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RegistrationFormSettings,
});

/** Registration page branding is expanded in the Details reference layout. */
function BrandingSectionShell({ form }: { form: WorkspaceForm }) {
  const { organization } = useOrganization();
  const isEvent = form.target_type === "event";

  const eventFn = useServerFn(getEvent);
  const eventQuery = useQuery({
    queryKey: ["event", form.target_id],
    queryFn: () => eventFn({ data: { id: form.target_id } }),
    enabled: isEvent,
  });
  const tournamentFn = useServerFn(getTournamentBySlug);
  const tournamentQuery = useQuery({
    queryKey: ["tournament", form.target_slug],
    queryFn: () => tournamentFn({ data: { slug: form.target_slug } }),
    enabled: !isEvent && !!form.target_slug,
  });
  // Event sections share the parent event's featured events, so their forms
  // offer no featured list of their own.
  const standaloneTournamentId =
    !isEvent && tournamentQuery.data && !tournamentQuery.data.event_id ? form.target_id : null;

  if (!organization) return null;
  const event = eventQuery.data;

  return (
    <div>
      <RegistrationBrandingEditor
        formId={form.id}
        organizationId={organization.id}
        eventId={isEvent ? form.target_id : null}
        tournamentId={standaloneTournamentId}
        eventName={form.target_name}
        eventDescription={event?.description ?? ""}
        event={
          event
            ? {
                start_date: event.start_date ?? null,
                end_date: event.end_date ?? null,
                venue: event.venue ?? null,
                city: event.city ?? null,
                description: event.description ?? null,
              }
            : undefined
        }
      />
    </div>
  );
}

/**
 * Tournament selection only exists once the event actually has tournaments.
 * While the event's tournaments are still loading a skeleton stands in, so the
 * card never flashes an empty configuration.
 */
function EventTournamentSelectionCard({
  form,
  editor,
}: {
  form: WorkspaceForm;
  editor: ReturnType<typeof useFormEditorContext>;
}) {
  const { tournaments, isLoading } = useEventTournaments(form.target_id);

  if (isLoading) {
    return (
      <CenterPanel>
        <Skeleton className="h-24 rounded-lg" />
      </CenterPanel>
    );
  }

  if (tournaments.length === 0) return null;

  return (
    <CenterPanel>
      <EventTournamentSelectionPanel
        eventId={form.target_id}
        selection={editor.selection}
        onChange={editor.patchSelection}
      />
    </CenterPanel>
  );
}

function RegistrationFormSettings() {
  const { formId } = Route.useParams();
  const { form } = useWorkspaceForm(formId);

  const editor = useFormEditorContext();

  if (!form) return null;

  if (form.target_type === "event") {
    return (
      <div className="registration-details-reference space-y-4">
        <EventTournamentSelectionCard form={form} editor={editor} />

        <BrandingSectionShell form={form} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {editor.status === "closed" ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={editor.togglingStatus}
            onClick={() => editor.setFormStatus("published")}
          >
            Reopen registration
          </Button>
        ) : editor.status === "published" ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={editor.togglingStatus}
            onClick={() => editor.setFormStatus("closed")}
          >
            Close registration
          </Button>
        ) : null}
      </div>

      <RegistrationCenterSettings tournamentId={form.target_id} editor={editor} />

      <BrandingSectionShell form={form} />
    </div>
  );
}
