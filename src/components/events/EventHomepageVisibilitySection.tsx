import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { toastError } from "@/lib/errors/toast";
import { homepageListingErrorMessage } from "@/services/academy/homepageListing-errors";
import {
  getAcademyEventHomepageSubmission,
  requestEventHomepageListing,
  resubmitEventHomepageListing,
  withdrawEventHomepageListing,
  type HomepageSubmission,
} from "@/services/academy/homepageListing.functions";

function formatMoment(value: string | null): string | null {
  return value
    ? new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : null;
}

function submissionLabel(submission: HomepageSubmission): string {
  if (submission.status === "pending") return "Pending review";
  if (submission.status === "changes_requested" || submission.status === "rejected")
    return "Changes requested";
  if (submission.status === "withdrawn") return "Withdrawn";
  if (submission.status === "expired") return "Expired";
  if (submission.publication_state === "scheduled") {
    return submission.display_from && new Date(submission.display_from) <= new Date()
      ? "Published"
      : "Scheduled";
  }
  if (submission.publication_state === "published") return "Published";
  return "Approved · not published";
}

export function EventHomepageVisibilitySection({
  eventId,
  slug,
}: {
  eventId: string;
  slug: string;
}) {
  const client = useQueryClient();
  const fetchSubmission = useServerFn(getAcademyEventHomepageSubmission);
  const request = useServerFn(requestEventHomepageListing);
  const resubmit = useServerFn(resubmitEventHomepageListing);
  const withdraw = useServerFn(withdrawEventHomepageListing);
  const queryKey = ["event-homepage-listing", eventId];
  const query = useQuery({
    queryKey,
    queryFn: () => fetchSubmission({ data: { eventId } }),
  });
  const [error, setError] = useState<string | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey });
  const requestMutation = useMutation({
    mutationFn: () => request({ data: { eventId } }),
    onSuccess: async () => {
      setError(null);
      toast.success("Event homepage listing request sent");
      await refresh();
    },
    onError: (cause) => {
      setError(homepageListingErrorMessage(cause, "Could not submit this event."));
      toastError(cause, "Could not submit this event");
    },
  });
  const resubmitMutation = useMutation({
    mutationFn: (submissionId: string) => resubmit({ data: { submissionId } }),
    onSuccess: async () => {
      setError(null);
      toast.success("Event resubmitted for review");
      await refresh();
    },
    onError: (cause) => {
      setError(homepageListingErrorMessage(cause, "Could not resubmit this event."));
      toastError(cause, "Could not resubmit this event");
    },
  });
  const withdrawMutation = useMutation({
    mutationFn: (submissionId: string) => withdraw({ data: { submissionId } }),
    onSuccess: async () => {
      setError(null);
      toast.success("Event listing request withdrawn");
      await refresh();
    },
    onError: (cause) => {
      setError(homepageListingErrorMessage(cause, "Could not withdraw this request."));
      toastError(cause, "Could not withdraw this request");
    },
  });

  const current = query.data;
  const busy =
    requestMutation.isPending || resubmitMutation.isPending || withdrawMutation.isPending;
  const canRequest = !current || current.status === "withdrawn" || current.status === "expired";
  const canManageRequest = current?.can_manage_request === true;
  const canResubmit =
    canManageRequest && (current?.status === "changes_requested" || current?.status === "rejected");
  const canWithdraw =
    canManageRequest &&
    current &&
    ["pending", "changes_requested", "approved"].includes(current.status);
  const published = current?.status === "approved" && current.publication_state === "published";
  const scheduled = current?.status === "approved" && current.publication_state === "scheduled";

  return (
    <section
      className="rounded-xl border bg-card p-4 sm:p-5"
      aria-labelledby="event-homepage-visibility-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">
            Public discovery
          </p>
          <h3 id="event-homepage-visibility-title" className="mt-1 text-lg font-semibold">
            Event homepage visibility
          </h3>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Submit this event as one public listing. Approval and publication are separate steps;
            its tournaments remain linked to the existing event.
          </p>
        </div>
        {current ? (
          <span className="rounded-full border px-3 py-1 text-xs font-semibold">
            {submissionLabel(current)}
          </span>
        ) : null}
      </div>

      {query.isPending ? (
        <p className="mt-4 text-sm text-muted-foreground" role="status">
          Loading event listing status…
        </p>
      ) : query.isError ? (
        <p className="mt-4 text-sm text-destructive" role="alert">
          {homepageListingErrorMessage(query.error, "Event listing status could not be loaded.")}
        </p>
      ) : current ? (
        <div className="mt-4 flex flex-col gap-4">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Submitted</dt>
              <dd className="mt-1 font-medium">{formatMoment(current.requested_at)}</dd>
            </div>
            {current.reviewed_at ? (
              <div>
                <dt className="text-muted-foreground">Reviewed</dt>
                <dd className="mt-1 font-medium">{formatMoment(current.reviewed_at)}</dd>
              </div>
            ) : null}
            {current.display_from || current.display_until ? (
              <div>
                <dt className="text-muted-foreground">Display period</dt>
                <dd className="mt-1 font-medium">
                  {[formatMoment(current.display_from), formatMoment(current.display_until)]
                    .filter(Boolean)
                    .join(" – ")}
                </dd>
              </div>
            ) : null}
          </dl>
          {current.rejection_reason &&
          ["changes_requested", "rejected"].includes(current.status) ? (
            <div className="rounded-lg border bg-muted/50 p-3 text-sm">
              <h4 className="font-semibold">Admin feedback</h4>
              <p className="mt-1 whitespace-pre-wrap leading-relaxed text-muted-foreground">
                {current.rejection_reason}
              </p>
            </div>
          ) : null}
          {current.status === "approved" && !published && !scheduled ? (
            <p className="text-sm text-muted-foreground">
              Approved, but not yet visible. An administrator must publish or schedule this event.
            </p>
          ) : null}
          {scheduled ? (
            <p className="text-sm text-muted-foreground">
              Approved and scheduled for public discovery.
            </p>
          ) : null}
          {published ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/50 p-3">
              <p className="text-sm">This event is published in public discovery.</p>
              <Link
                className="font-semibold text-primary underline-offset-4 hover:underline"
                to="/tournaments"
              >
                Open public discovery
              </Link>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <Link
              className="font-semibold text-primary underline-offset-4 hover:underline"
              to="/event/$slug"
              params={{ slug }}
            >
              View public event page
            </Link>
            {published ? (
              <Link
                className="font-semibold text-primary underline-offset-4 hover:underline"
                to="/register/event/$slug"
                params={{ slug }}
              >
                Open event registration
              </Link>
            ) : null}
          </div>
          {current.history.length ? (
            <details className="border-t pt-3 text-sm">
              <summary className="cursor-pointer font-medium">
                Review history ({current.history.length})
              </summary>
              <ol className="mt-3 flex flex-col gap-2">
                {current.history.map((item, index) => (
                  <li
                    key={`${item.action}-${item.occurred_at}-${index}`}
                    className="flex flex-col gap-1 text-muted-foreground sm:flex-row sm:justify-between"
                  >
                    <span className="capitalize">
                      {item.action.replaceAll("_", " ")}
                      {item.reason ? `: ${item.reason}` : ""}
                    </span>
                    <time dateTime={item.occurred_at}>{formatMoment(item.occurred_at)}</time>
                  </li>
                ))}
              </ol>
            </details>
          ) : null}
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">
          Not submitted. Request a listing for the complete event.
        </p>
      )}

      {error ? (
        <p className="mt-4 text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        {canRequest ? (
          <button
            type="button"
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            disabled={busy || query.isPending || query.isError}
            onClick={() => requestMutation.mutate()}
          >
            {requestMutation.isPending ? "Submitting…" : "Request homepage listing"}
          </button>
        ) : null}
        {canResubmit && current ? (
          <button
            type="button"
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            disabled={busy}
            onClick={() => resubmitMutation.mutate(current.id)}
          >
            {resubmitMutation.isPending ? "Resubmitting…" : "Resubmit for review"}
          </button>
        ) : null}
        {canWithdraw && current ? (
          <button
            type="button"
            className="rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50"
            disabled={busy}
            onClick={() => withdrawMutation.mutate(current.id)}
          >
            {withdrawMutation.isPending ? "Withdrawing…" : "Withdraw request"}
          </button>
        ) : null}
      </div>
    </section>
  );
}
