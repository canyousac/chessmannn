// Shareable feedback page named after the tournament: /t/<slug>/feedback.

import { createFileRoute } from "@tanstack/react-router";
import { getPublicFeedbackFormBySlug } from "@/services/feedback/publicFeedback.functions";
import { PublicFeedbackPage } from "@/components/feedback/PublicFeedbackPage";
import { publicFeedbackHead } from "@/lib/feedback/head";

export const Route = createFileRoute("/t_/$slug/feedback")({
  loader: ({ params }) =>
    getPublicFeedbackFormBySlug({ data: { kind: "tournament", slug: params.slug } }),
  head: ({ loaderData }) => publicFeedbackHead(loaderData?.title),
  component: TournamentFeedbackPage,
});

function TournamentFeedbackPage() {
  return <PublicFeedbackPage form={Route.useLoaderData()} />;
}
