import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { toastError } from "@/lib/errors/toast";
import { homepageListingErrorMessage } from "@/services/academy/homepageListing-errors";
import {
  getAdminEventHomepageListingHistory,
  getAdminHomepageListingHistory,
  publishEventHomepageListing,
  publishHomepageListing,
  reviewEventHomepageListing,
  reviewHomepageListing,
  type HomepageAdminListing,
  type HomepageAdminBucket,
} from "@/services/academy/homepageListing.functions";

function displayDate(value: string | null): string {
  if (!value) return "Not set";
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function tournamentDate(value: string | null): string {
  if (!value) return "Date not set";
  return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { dateStyle: "medium" });
}

function formatName(format: string): string {
  if (format === "dutch_swiss") return "Swiss";
  if (format === "round_robin") return "Round robin";
  if (format === "manual") return "Manual pairing";
  return format;
}

function toIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date.toISOString();
}

export function HomepageListingCard({
  listing,
  bucket,
}: {
  listing: HomepageAdminListing;
  bucket: HomepageAdminBucket;
}) {
  const queryClient = useQueryClient();
  const review = useServerFn(reviewHomepageListing);
  const reviewEvent = useServerFn(reviewEventHomepageListing);
  const publish = useServerFn(publishHomepageListing);
  const publishEvent = useServerFn(publishEventHomepageListing);
  const fetchHistory = useServerFn(getAdminHomepageListingHistory);
  const fetchEventHistory = useServerFn(getAdminEventHomepageListingHistory);
  const isEvent = listing.target_type === "event";
  const targetName = listing.target_name ?? listing.tournament_name ?? "";
  const [feedback, setFeedback] = useState("");
  const [notes, setNotes] = useState("");
  const [displayFrom, setDisplayFrom] = useState("");
  const [displayUntil, setDisplayUntil] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const history = useQuery({
    queryKey: [
      "admin",
      "homepage-listing-history",
      listing.target_type ?? "tournament",
      listing.id,
    ],
    queryFn: () =>
      isEvent
        ? fetchEventHistory({ data: { submissionId: listing.id } })
        : fetchHistory({ data: { submissionId: listing.id } }),
    enabled: historyOpen,
    staleTime: 30_000,
  });

  const reviewMutation = useMutation({
    mutationFn: (decision: "changes_requested" | "rejected" | "approved") =>
      (isEvent ? reviewEvent : review)({
        data: {
          submissionId: listing.id,
          decision,
          reason: decision === "approved" ? "" : feedback,
          adminNotes: notes,
        },
      }),
    onSuccess: async (_data, decision) => {
      setActionError(null);
      toast.success(decision === "approved" ? "Listing approved" : "Review saved");
      await queryClient.invalidateQueries({ queryKey: ["admin", "homepage-listings"] });
      await queryClient.invalidateQueries({
        queryKey: [
          "admin",
          "homepage-listing-history",
          listing.target_type ?? "tournament",
          listing.id,
        ],
      });
    },
    onError: (cause) => {
      setActionError(homepageListingErrorMessage(cause, "Review action failed.", "admin"));
      toastError(cause, "Could not save the review");
    },
  });

  const publishMutation = useMutation({
    mutationFn: (action: "publish" | "schedule" | "unpublish") =>
      (isEvent ? publishEvent : publish)({
        data: {
          submissionId: listing.id,
          action,
          displayFrom: action === "schedule" ? toIso(displayFrom) : null,
          displayUntil: action !== "unpublish" ? toIso(displayUntil) : null,
        },
      }),
    onSuccess: async (_data, action) => {
      setActionError(null);
      toast.success(
        action === "unpublish"
          ? "Listing unpublished"
          : action === "schedule"
            ? "Publication scheduled"
            : "Listing published",
      );
      await queryClient.invalidateQueries({ queryKey: ["admin", "homepage-listings"] });
      await queryClient.invalidateQueries({
        queryKey: [
          "admin",
          "homepage-listing-history",
          listing.target_type ?? "tournament",
          listing.id,
        ],
      });
    },
    onError: (cause) => {
      setActionError(homepageListingErrorMessage(cause, "Publication action failed.", "admin"));
      toastError(cause, "Could not update publication");
    },
  });

  const reviewable = bucket === "pending";
  const approvedWaiting =
    listing.status === "approved" && listing.publication_state === "unpublished";
  const scheduled = listing.publication_state === "scheduled";
  const published =
    listing.publication_state === "published" ||
    (scheduled && listing.display_from !== null && new Date(listing.display_from) <= new Date());
  const busy = reviewMutation.isPending || publishMutation.isPending;
  const location = [listing.venue, listing.city].filter(Boolean).join(" · ");

  return (
    <article className="overflow-hidden rounded-xl border bg-card">
      <div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                {isEvent ? "Event" : "Tournament"} · {listing.academy_name} ·{" "}
                {listing.status.replaceAll("_", " ")}
              </p>
              <h2 className="mt-1 text-lg font-semibold leading-snug">{targetName}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Requested {displayDate(listing.requested_at)}
              </p>
            </div>
            {listing.academy_logo ? (
              <img
                className="size-11 rounded-full border object-cover"
                src={listing.academy_logo}
                alt={`${listing.academy_name} logo`}
              />
            ) : null}
          </div>

          <dl className="grid gap-x-5 gap-y-3 text-sm sm:grid-cols-2 xl:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">
                {isEvent ? "Event dates" : "Tournament dates"}
              </dt>
              <dd className="mt-1 font-medium">
                {tournamentDate(listing.start_date)}
                {listing.end_date && listing.end_date !== listing.start_date
                  ? ` – ${tournamentDate(listing.end_date)}`
                  : ""}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Venue and city</dt>
              <dd className="mt-1 font-medium">{location || "Not set"}</dd>
            </div>
            {isEvent ? (
              <div>
                <dt className="text-muted-foreground">Included tournaments</dt>
                <dd className="mt-1 font-medium">
                  {listing.section_count ?? 0}
                  {(listing.sections ?? []).length
                    ? ` · ${(listing.sections ?? []).map((section) => `${section.name}${section.category ? ` (${formatName(section.category)})` : ""}`).join(", ")}`
                    : " · none attached"}
                </dd>
              </div>
            ) : (
              <div>
                <dt className="text-muted-foreground">Format</dt>
                <dd className="mt-1 font-medium">
                  {listing.pairing_system ? formatName(listing.pairing_system) : "Not set"}
                  {listing.num_rounds ? ` · ${listing.num_rounds} rounds` : ""}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-muted-foreground">Lifecycle</dt>
              <dd className="mt-1 font-medium">
                {listing.tournament_status ?? listing.target_status ?? "Unknown"}
                {listing.is_public ? " · public page enabled" : " · public page not enabled"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Registration</dt>
              <dd className="mt-1 font-medium">
                {listing.registration_available ? "Available" : "No published form"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Display period</dt>
              <dd className="mt-1 font-medium">
                {listing.display_from ? displayDate(listing.display_from) : "Not scheduled"}
                {listing.display_until ? ` – ${displayDate(listing.display_until)}` : ""}
              </dd>
            </div>
          </dl>

          {listing.rejection_reason ? (
            <div className="rounded-lg border bg-muted/50 p-3 text-sm">
              <h3 className="font-semibold">Academy feedback</h3>
              <p className="mt-1 whitespace-pre-wrap text-muted-foreground">
                {listing.rejection_reason}
              </p>
            </div>
          ) : null}
          {listing.admin_notes ? (
            <div className="rounded-lg border border-dashed p-3 text-sm">
              <h3 className="font-semibold">Internal notes</h3>
              <p className="mt-1 whitespace-pre-wrap text-muted-foreground">
                {listing.admin_notes}
              </p>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-3 text-sm">
            {isEvent ? (
              <>
                <Link
                  className="font-semibold text-primary underline-offset-4 hover:underline"
                  to="/event/$slug"
                  params={{ slug: listing.slug }}
                >
                  Existing public event page
                </Link>
                {listing.registration_available ? (
                  <Link
                    className="font-semibold text-primary underline-offset-4 hover:underline"
                    to="/register/event/$slug"
                    params={{ slug: listing.slug }}
                  >
                    Existing event registration
                  </Link>
                ) : null}
              </>
            ) : (
              <>
                <Link
                  className="font-semibold text-primary underline-offset-4 hover:underline"
                  to="/t/$slug"
                  params={{ slug: listing.slug }}
                  search={{ tab: "results" }}
                >
                  Existing tournament page
                </Link>
                {listing.registration_available ? (
                  <Link
                    className="font-semibold text-primary underline-offset-4 hover:underline"
                    to="/t/$slug/register"
                    params={{ slug: listing.slug }}
                  >
                    Public registration page
                  </Link>
                ) : null}
              </>
            )}
          </div>

          {reviewable ? (
            <section className="flex flex-col gap-3 border-t pt-4" aria-label="Review submission">
              <label className="flex flex-col gap-1 text-sm font-medium">
                Feedback to academy
                <textarea
                  className="min-h-20 rounded-lg border bg-background p-3 font-normal"
                  value={feedback}
                  onChange={(event) => setFeedback(event.target.value)}
                  maxLength={2000}
                  placeholder="Required when requesting changes or rejecting"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Internal admin notes
                <textarea
                  className="min-h-16 rounded-lg border bg-background p-3 font-normal"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  maxLength={4000}
                  placeholder="Visible to administrators only"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50"
                  disabled={busy || feedback.trim().length < 5}
                  onClick={() => reviewMutation.mutate("changes_requested")}
                >
                  Request changes
                </button>
                <button
                  type="button"
                  className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50"
                  disabled={busy || feedback.trim().length < 5}
                  onClick={() => reviewMutation.mutate("rejected")}
                >
                  Reject
                </button>
                <button
                  type="button"
                  className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                  disabled={busy}
                  onClick={() => reviewMutation.mutate("approved")}
                >
                  Approve
                </button>
              </div>
            </section>
          ) : null}

          {approvedWaiting || scheduled ? (
            <section
              className="flex flex-col gap-3 border-t pt-4"
              aria-label="Publication controls"
            >
              <p className="text-sm font-semibold">
                {approvedWaiting
                  ? "Approved · awaiting publication"
                  : published
                    ? "Published"
                    : "Scheduled"}
              </p>
              {!scheduled ? (
                <label className="flex max-w-xs flex-col gap-1 text-sm font-medium">
                  Optional display end
                  <input
                    className="rounded-lg border bg-background px-3 py-2 font-normal"
                    type="datetime-local"
                    value={displayUntil}
                    onChange={(event) => setDisplayUntil(event.target.value)}
                  />
                </label>
              ) : null}
              {approvedWaiting ? (
                <>
                  <button
                    type="button"
                    className="w-fit rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                    disabled={
                      busy ||
                      !listing.is_public ||
                      (!isEvent &&
                        ["finished", "archived"].includes(listing.tournament_status ?? ""))
                    }
                    onClick={() => publishMutation.mutate("publish")}
                  >
                    Publish now
                  </button>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="flex min-w-52 flex-col gap-1 text-sm font-medium">
                      Schedule publication
                      <input
                        className="rounded-lg border bg-background px-3 py-2 font-normal"
                        type="datetime-local"
                        value={displayFrom}
                        onChange={(event) => setDisplayFrom(event.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50"
                      disabled={
                        busy ||
                        !displayFrom ||
                        !listing.is_public ||
                        listing.tournament_status === "finished" ||
                        listing.tournament_status === "archived"
                      }
                      onClick={() => publishMutation.mutate("schedule")}
                    >
                      Schedule
                    </button>
                  </div>
                  {!listing.is_public ? (
                    <p className="text-xs text-muted-foreground">
                      Enable the existing public tournament page before publishing this listing.
                    </p>
                  ) : null}
                </>
              ) : null}
              {scheduled || published ? (
                <button
                  type="button"
                  className="w-fit rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50"
                  disabled={busy}
                  onClick={() => publishMutation.mutate("unpublish")}
                >
                  Unpublish listing
                </button>
              ) : null}
            </section>
          ) : null}

          {actionError ? (
            <p className="text-sm text-destructive" role="alert">
              {actionError}
            </p>
          ) : null}
        </div>

        <aside className="rounded-lg border bg-background p-4" aria-label="Public card preview">
          <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Public card preview
          </p>
          <div className="mt-3 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span
                className={
                  (listing.tournament_status ?? listing.target_status) === "running"
                    ? "rounded-full bg-destructive/10 px-2.5 py-1 text-xs font-semibold text-destructive"
                    : "rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary"
                }
              >
                {isEvent ? "EVENT" : (listing.tournament_status ?? "upcoming").toUpperCase()}
              </span>
              {listing.registration_available ? (
                <span className="text-xs text-muted-foreground">Registration open</span>
              ) : null}
            </div>
            {isEvent && listing.banner_url ? (
              <img
                className="h-28 w-full rounded-md object-cover"
                src={listing.banner_url}
                alt={`${targetName} event banner`}
              />
            ) : null}
            <span className="w-fit rounded-full border px-2 py-1 text-[0.65rem] font-semibold uppercase tracking-wide">
              {isEvent ? "Event" : "Tournament"}
            </span>
            <h3 className="font-semibold leading-snug">{targetName}</h3>
            <p className="text-sm text-muted-foreground">{listing.academy_name}</p>
            <div className="border-t pt-3 text-sm">
              <p>{tournamentDate(listing.start_date)}</p>
              <p className="mt-1 text-muted-foreground">{location || "Venue not set"}</p>
              {isEvent ? (
                <p className="mt-1 text-muted-foreground">
                  {listing.section_count ?? 0} tournaments ·{" "}
                  {(listing.sections ?? []).map((section) => section.name).join(", ") ||
                    "No tournaments listed"}
                </p>
              ) : (
                <p className="mt-1 text-muted-foreground">
                  {listing.pairing_system ? formatName(listing.pairing_system) : "Format not set"}
                  {listing.num_rounds ? ` · ${listing.num_rounds} rounds` : ""}
                </p>
              )}
            </div>
            <span className="text-sm font-semibold text-primary">
              {isEvent ? "View event →" : "View tournament →"}
            </span>
          </div>
        </aside>
      </div>

      <details
        className="border-t px-4 py-3 sm:px-5"
        open={historyOpen}
        onToggle={(event) => setHistoryOpen(event.currentTarget.open)}
      >
        <summary className="cursor-pointer text-sm font-semibold">Review history</summary>
        {history.isPending ? (
          <p className="mt-3 text-sm text-muted-foreground">Loading history…</p>
        ) : null}
        {history.isError ? (
          <p className="mt-3 text-sm text-destructive" role="alert">
            {homepageListingErrorMessage(history.error, "Could not load review history.", "admin")}
          </p>
        ) : null}
        {history.data ? (
          <ol className="mt-3 flex flex-col gap-3 text-sm">
            {history.data.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap justify-between gap-2 border-l-2 border-primary/40 pl-3"
              >
                <div>
                  <p className="font-medium capitalize">{entry.action.replaceAll("_", " ")}</p>
                  <p className="text-xs text-muted-foreground">{entry.actor_name ?? "System"}</p>
                  {typeof entry.metadata["reason"] === "string" ? (
                    <p className="mt-1 text-muted-foreground">{entry.metadata["reason"]}</p>
                  ) : null}
                </div>
                <time className="text-xs text-muted-foreground" dateTime={entry.occurred_at}>
                  {displayDate(entry.occurred_at)}
                </time>
              </li>
            ))}
          </ol>
        ) : null}
      </details>
    </article>
  );
}
