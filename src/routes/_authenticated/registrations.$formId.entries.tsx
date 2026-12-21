// Registration form workspace — Registrations (submissions) tab.
//
// Reuses the existing registration inbox for tournament-target forms; event
// forms list their submissions across the event's tournaments. Registration
// submissions and tournament players stay separate records.

import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo } from "react";

import { CenterPanel } from "@/components/registration/center/CenterShell";
import { RegistrationInbox } from "@/components/registration/inbox/RegistrationInbox";
import { useWorkspaceForm } from "@/components/registration/workspace/useWorkspaceForm";
import { eventEntryCounts, eventEntryRows } from "@/lib/registration/eventEntryView";
import { listWorkspaceSubmissions } from "@/services/registration/registrationWorkspace.functions";
import { RegistrationEntriesPanel } from "@/components/registration/workspace/RegistrationEntriesPanel";

export const Route = createFileRoute("/_authenticated/registrations/$formId/entries")({
  head: () => ({
    meta: [
      { title: "Registration Entries — ChessManager" },
      { name: "description", content: "Review and manage player entries for your chess event." },
      { property: "og:title", content: "Registration Entries — ChessManager" },
      {
        property: "og:description",
        content: "Review and manage player entries for your chess event.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RegistrationFormSubmissions,
});

function RegistrationFormSubmissions() {
  const { formId } = Route.useParams();
  const { form } = useWorkspaceForm(formId);

  const submissions = useServerFn(listWorkspaceSubmissions);
  const submissionsQuery = useQuery({
    queryKey: ["registration-workspace", "submissions"],
    queryFn: () => submissions({ data: undefined }),
    enabled: Boolean(form && form.target_type === "event"),
  });
  const navigate = useNavigate();
  const openReview = (registrationId: string) =>
    void navigate({
      to: "/registrations/$formId/review/$registrationId",
      params: { formId, registrationId },
    });

  const rows = useMemo(
    () => eventEntryRows(submissionsQuery.data ?? [], formId),
    [submissionsQuery.data, formId],
  );

  const counts = useMemo(
    () =>
      submissionsQuery.data
        ? eventEntryCounts(submissionsQuery.data, formId)
        : { total: form?.registrations ?? 0, pending: form?.pending ?? 0 },
    [submissionsQuery.data, formId, form?.registrations, form?.pending],
  );

  if (!form) return null;

  if (form.target_type === "tournament") {
    return (
      <CenterPanel className="px-0 py-0 sm:px-0">
        <div className="p-4 sm:p-5">
          <RegistrationInbox tournamentId={form.target_id} />
        </div>
      </CenterPanel>
    );
  }

  return (
    <RegistrationEntriesPanel
      entries={rows}
      total={counts.total}
      pending={counts.pending}
      loading={submissionsQuery.isLoading}
      error={Boolean(submissionsQuery.error)}
      fetching={submissionsQuery.isFetching}
      onRetry={() => void submissionsQuery.refetch()}
      onReview={openReview}
    />
  );
}
