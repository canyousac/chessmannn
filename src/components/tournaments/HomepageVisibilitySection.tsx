import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { toastError } from "@/lib/errors/toast";
import { homepageListingErrorMessage } from "@/services/academy/homepageListing-errors";
import {
  getAcademyHomepageSubmission,
  requestHomepageListing,
  resubmitHomepageListing,
  withdrawHomepageListing,
  type HomepageSubmission,
} from "@/services/academy/homepageListing.functions";

function formatMoment(value: string | null): string | null {
  if (!value) return null;
  return new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function submissionLabel(submission: HomepageSubmission): string {
  if (submission.status === "pending") return "Pending review";
  if (submission.status === "changes_requested") return "Changes requested";
  if (submission.status === "rejected") return "Changes requested";
  if (submission.status === "withdrawn") return "Withdrawn";
  if (submission.status === "expired") return "Expired";
  if (submission.status === "approved" && submission.publication_state === "scheduled") {
    return submission.display_from && new Date(submission.display_from) <= new Date()
      ? "Published"
      : "Scheduled";
  }
  if (submission.status === "approved" && submission.publication_state === "published")
    return "Published";
  return "Approved";
}

export function HomepageVisibilitySection({ tournamentId }: { tournamentId: string }) {
  const queryClient = useQueryClient();
  const fetchSubmission = useServerFn(getAcademyHomepageSubmission);
  const request = useServerFn(requestHomepageListing);
  const resubmit = useServerFn(resubmitHomepageListing);
  const withdraw = useServerFn(withdrawHomepageListing);
  const queryKey = ["homepage-listing", tournamentId];
  const submission = useQuery({
    queryKey,
    queryFn: () => fetchSubmission({ data: { tournamentId } }),
  });
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => queryClient.invalidateQueries({ queryKey });
  const requestMutation = useMutation({
    mutationFn: () => request({ data: { tournamentId } }),
    onSuccess: async () => {
      setError(null);
      toast.success("Homepage listing request sent");
      await refresh();
    },
    onError: (cause) => {
      setError(homepageListingErrorMessage(cause, "Could not submit this tournament."));
      toastError(cause, "Could not submit this tournament");
    },
  });
  const resubmitMutation = useMutation({
    mutationFn: (submissionId: string) => resubmit({ data: { submissionId } }),
    onSuccess: async () => {
      setError(null);
      toast.success("Tournament resubmitted for review");
      await refresh();
    },
    onError: (cause) => {
      setError(homepageListingErrorMessage(cause, "Could not resubmit this tournament."));
      toastError(cause, "Could not resubmit this tournament");
    },
  });
  const withdrawMutation = useMutation({
    mutationFn: (submissionId: string) => withdraw({ data: { submissionId } }),
    onSuccess: async () => {
      setError(null);
      toast.success("Homepage listing request withdrawn");
      await refresh();
    },
    onError: (cause) => {
      setError(homepageListingErrorMessage(cause, "Could not withdraw this request."));
      toastError(cause, "Could not withdraw this request");
    },
  });

  const current = submission.data;
  const busy =
    requestMutation.isPending || resubmitMutation.isPending || withdrawMutation.isPending;
  const canRequest = !current || current.status === "withdrawn" || current.status === "expired";
  const canResubmit = current?.status === "changes_requested" || current?.status === "rejected";
  const canWithdraw =
    current && ["pending", "changes_requested", "approved"].includes(current.status);
  const published =
    current?.status === "approved" &&
    (current.publication_state === "published" ||
      (current.publication_state === "scheduled" &&
        current.display_from !== null &&
        new Date(current.display_from) <= new Date()));
  const scheduled =
    current?.status === "approved" && current.publication_state === "scheduled" && !published;
  const displayPeriod = current
    ? [formatMoment(current.display_from), formatMoment(current.display_until)]
        .filter(Boolean)
        .join(" – ")
    : "";

  return (
    <section
      className="rounded-xl border bg-card p-4 sm:p-5"
      aria-labelledby="homepage-visibility-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">
            Public discovery
          </p>
          <h2 id="homepage-visibility-title" className="mt-1 text-lg font-semibold">
            Homepage visibility
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Request ChessManager review before this tournament can appear in public discovery.
            Approval and publication are separate steps.
          </p>
        </div>
        {current ? (
          <span className="rounded-full border px-3 py-1 text-xs font-semibold">
            {submission.isPending ? "Loading status" : submissionLabel(current)}
          </span>
        ) : null}
      </div>

      {submission.isPending ? (
        <p className="mt-4 text-sm text-muted-foreground" role="status">
          Loading homepage visibility…
        </p>
      ) : submission.isError ? (
        <p className="mt-4 text-sm text-destructive" role="alert">
          {homepageListingErrorMessage(
            submission.error,
            "Homepage visibility status could not be loaded.",
          )}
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
            {displayPeriod ? (
              <div>
                <dt className="text-muted-foreground">Display period</dt>
                <dd className="mt-1 font-medium">{displayPeriod}</dd>
              </div>
            ) : null}
          </dl>

          {current.rejection_reason &&
          (current.status === "changes_requested" || current.status === "rejected") ? (
            <div className="rounded-lg border border-border bg-muted/50 p-3 text-sm">
              <h3 className="font-semibold">Admin feedback</h3>
              <p className="mt-1 whitespace-pre-wrap leading-relaxed text-muted-foreground">
                {current.rejection_reason}
              </p>
            </div>
          ) : null}

          {current.status === "approved" && !published && !scheduled ? (
            <p className="text-sm leading-relaxed text-muted-foreground">
              Approved, but not yet visible. An administrator must publish it or schedule a
              publication time.
            </p>
          ) : null}
          {scheduled ? (
            <p className="text-sm leading-relaxed text-muted-foreground">
              Approved and scheduled. It will appear in discovery at the scheduled time.
            </p>
          ) : null}
          {published ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/50 p-3">
              <p className="text-sm">This tournament is published in public discovery.</p>
              <Link
                className="font-semibold text-primary underline-offset-4 hover:underline"
                to="/tournaments"
              >
                Open public discovery
              </Link>
            </div>
          ) : null}
          {current.status === "expired" ? (
            <p className="text-sm text-muted-foreground">
              This listing has expired. The tournament and its registration history are unchanged.
            </p>
          ) : null}
          {current.status === "withdrawn" ? (
            <p className="text-sm text-muted-foreground">
              This request was withdrawn. You can submit it again if needed.
            </p>
          ) : null}

          {current.history.length > 0 ? (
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
          Not submitted. Request a listing to begin admin review.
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
            disabled={busy || submission.isPending || submission.isError}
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
