// Registration form workspace — Edit Form tab.
//
// The primary working screen: the questions players answer. Editor state is
// shared with the header (Publish), Display Details and Form details, so there
// is a single draft, not two.

import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { RegistrationBuilderPanel } from "@/components/registration/center/RegistrationBuilderPanel";
import { useFormEditorContext } from "@/components/registration/workspace/FormEditorContext";
import { useWorkspaceForm } from "@/components/registration/workspace/useWorkspaceForm";

export const Route = createFileRoute("/_authenticated/registrations/$formId/form")({
  head: () => ({
    meta: [
      { title: "Edit Form — ChessManager" },
      {
        name: "description",
        content: "Set the player questions for your chess event registration.",
      },
      { property: "og:title", content: "Edit Form — ChessManager" },
      {
        property: "og:description",
        content: "Set the player questions for your chess event registration.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RegistrationFormBuilderTab,
});

function RegistrationFormBuilderTab() {
  const { formId } = Route.useParams();
  const navigate = useNavigate();
  const { form } = useWorkspaceForm(formId);
  const editor = useFormEditorContext();

  if (!form) return null;

  return (
    <RegistrationBuilderPanel
      editor={editor}
      onOpenPaymentSettings={() =>
        void navigate({ to: "/registrations/$formId/fee", params: { formId } })
      }
    />
  );
}
