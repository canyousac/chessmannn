// Registration form workspace — index.
//
// The Overview tab was removed: Entries is the main working view, so opening a
// registration lands there directly. This route only redirects.

import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/registrations/$formId/")({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: "/registrations/$formId/entries",
      params: { formId: params.formId },
      replace: true,
    });
  },
});
