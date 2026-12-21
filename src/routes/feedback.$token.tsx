// Public feedback form page by token. Kept so links shared before the
// event/tournament-named URLs keep working. The loader reads the published
// definition through the scoped RPC; drafts, closed forms and unfinished
// targets all resolve to the same "unavailable" state server-side.

import { createFileRoute } from "@tanstack/react-router";
import { getPublicFeedbackForm } from "@/services/feedback/publicFeedback.functions";
import { PublicFeedbackPage } from "@/components/feedback/PublicFeedbackPage";
import { publicFeedbackHead } from "@/lib/feedback/head";

export const Route = createFileRoute("/feedback/$token")({
  loader: ({ params }) => getPublicFeedbackForm({ data: { token: params.token } }),
  head: ({ loaderData }) => publicFeedbackHead(loaderData?.title),
  component: FeedbackPage,
});

function FeedbackPage() {
  return <PublicFeedbackPage form={Route.useLoaderData()} />;
}
