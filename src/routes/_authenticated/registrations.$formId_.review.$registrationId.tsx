// Full-page registration review.
//
// Opens from Registration → Entries. It escapes the form workspace tab layout so
// the review gets the full content width, and it renders the existing
// registration and payment review content side by side — no nested side panels.

import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

import { CenterBreadcrumb } from "@/components/registration/center/CenterShell";
import { RegistrationReviewWorkspace } from "@/components/registration/review/RegistrationReviewWorkspace";
import { useWorkspaceForm } from "@/components/registration/workspace/useWorkspaceForm";

export const Route = createFileRoute(
  "/_authenticated/registrations/$formId_/review/$registrationId",
)({
  head: () => ({
    meta: [
      { title: "Registration review — ChessManager" },
      {
        name: "description",
        content:
          "Review a participant, their answers and their payment proof, then approve or reject.",
      },
      { property: "og:title", content: "Registration review — ChessManager" },
      {
        property: "og:description",
        content:
          "Review a participant, their answers and their payment proof, then approve or reject.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RegistrationReviewPage,
});

function RegistrationReviewPage() {
  const { formId, registrationId } = Route.useParams();
  const { form } = useWorkspaceForm(formId);

  const tournamentId = form && form.target_type === "tournament" ? form.target_id : undefined;

  return (
    <div className="mx-auto w-full max-w-[1064px] space-y-5 px-4 py-6 sm:px-6">
      <CenterBreadcrumb
        items={[
          <Link key="root" to="/registrations" search={{ tab: "all" as const }}>
            Registrations
          </Link>,
          <Link key="form" to="/registrations/$formId/entries" params={{ formId }}>
            {form?.name ?? "Registration"}
          </Link>,
          "Review",
        ]}
      />

      <Link
        to="/registrations/$formId/entries"
        params={{ formId }}
        className="inline-flex items-center gap-1.5 type-caption-1 text-text-muted hover:text-text-secondary"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        Back to entries
      </Link>

      <RegistrationReviewWorkspace registrationId={registrationId} tournamentId={tournamentId} />
    </div>
  );
}
