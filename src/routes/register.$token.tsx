// Phase 2.4 — the public registration entry point (ADR-0027 §7).
//
// Public route: no auth gate, SSR on. The flow itself lives in
// PublicRegistrationFlow, shared with the readable `/t/{slug}/register` link.

import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";

import {
  PublicRegistrationFlow,
  RegistrationUnavailable,
  validateRegistrationSearch,
} from "@/components/registration/public/PublicRegistrationFlow";
import { buildEventSocialMeta, eventSocialMetaTags } from "@/lib/events/social-meta";
import { publicRegistrationPath } from "@/lib/registration/public-link";
import { getPublicFormSocialMeta } from "@/services/events/eventSocialMeta.functions";

export const Route = createFileRoute("/register/$token")({
  validateSearch: validateRegistrationSearch,
  // Crawlers (WhatsApp, X, LinkedIn) read only the server HTML, so the share
  // preview is resolved in the loader and rendered during SSR.
  loader: ({ params }) => getPublicFormSocialMeta({ data: { token: params.token } }),
  head: ({ params, loaderData }) => ({
    meta: eventSocialMetaTags(
      loaderData ??
        buildEventSocialMeta({ slug: params.token, path: publicRegistrationPath(params.token) }),
    ),
    links: [{ rel: "canonical", href: loaderData?.url ?? publicRegistrationPath(params.token) }],
  }),
  component: PublicRegistrationPage,
  errorComponent: RegistrationUnavailable,
  notFoundComponent: RegistrationUnavailable,
});

function PublicRegistrationPage() {
  const { token } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const clearSearch = useCallback(() => {
    void navigate({
      search: (previous) => ({ ...previous, new: undefined, r: undefined, step: undefined }),
      replace: true,
    });
  }, [navigate]);
  return <PublicRegistrationFlow token={token} search={search} clearSearch={clearSearch} />;
}
