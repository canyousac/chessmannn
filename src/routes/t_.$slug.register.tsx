// Readable tournament registration link: /t/<slug>/register. Resolves the
// tournament's live form token server-side and renders the same flow as the
// token link, which keeps working for links already shared.

import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";

import {
  PublicRegistrationFlow,
  RegistrationUnavailable,
  validateRegistrationSearch,
} from "@/components/registration/public/PublicRegistrationFlow";
import { buildEventSocialMeta, eventSocialMetaTags } from "@/lib/events/social-meta";
import { tournamentRegistrationPath } from "@/lib/registration/public-link";
import { getPublicTournamentRegistration } from "@/services/registration/publicTournamentRegistration.functions";

export const Route = createFileRoute("/t_/$slug/register")({
  validateSearch: validateRegistrationSearch,
  loader: ({ params }) => getPublicTournamentRegistration({ data: { slug: params.slug } }),
  head: ({ params, loaderData }) => {
    const path = tournamentRegistrationPath(params.slug);
    const meta = loaderData?.meta ?? buildEventSocialMeta({ slug: params.slug, path });
    return {
      meta: eventSocialMetaTags(meta),
      links: [{ rel: "canonical", href: meta.url ?? path }],
    };
  },
  component: TournamentRegistrationPage,
  errorComponent: RegistrationUnavailable,
  notFoundComponent: RegistrationUnavailable,
});

function TournamentRegistrationPage() {
  const { token } = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const clearSearch = useCallback(() => {
    void navigate({
      search: (previous) => ({ ...previous, new: undefined, r: undefined, step: undefined }),
      replace: true,
    });
  }, [navigate]);
  if (!token) return <RegistrationUnavailable />;
  return (
    <PublicRegistrationFlow
      key={token}
      token={token}
      search={search}
      clearSearch={clearSearch}
      eventSlugFallback={false}
    />
  );
}
