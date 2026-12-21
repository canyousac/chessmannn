// Shareable feedback page named after the event: /event/<slug>/feedback.

import { createFileRoute } from "@tanstack/react-router";
import { getPublicFeedbackFormBySlug } from "@/services/feedback/publicFeedback.functions";
import { PublicFeedbackPage } from "@/components/feedback/PublicFeedbackPage";
import { publicFeedbackHead } from "@/lib/feedback/head";

export const Route = createFileRoute("/event_/$slug/feedback")({
  loader: ({ params }) =>
    getPublicFeedbackFormBySlug({ data: { kind: "event", slug: params.slug } }),
  head: ({ loaderData }) => publicFeedbackHead(loaderData?.title),
  component: EventFeedbackPage,
});

function EventFeedbackPage() {
  return <PublicFeedbackPage form={Route.useLoaderData()} />;
}
