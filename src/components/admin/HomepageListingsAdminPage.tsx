import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw } from "lucide-react";
import { AdminTabs } from "@/components/admin/AdminTabs";
import { homepageListingErrorMessage } from "@/services/academy/homepageListing-errors";
import { HomepageListingCard } from "@/components/admin/HomepageListingCard";
import {
  listAdminHomepageListingsCombined,
  type HomepageAdminBucket,
} from "@/services/academy/homepageListing.functions";

const PAGE_SIZE = 25;
const BUCKETS: { value: HomepageAdminBucket; label: string }[] = [
  { value: "pending", label: "Pending requests" },
  { value: "changes_requested", label: "Changes requested" },
  { value: "approved", label: "Approved / awaiting" },
  { value: "scheduled", label: "Scheduled" },
  { value: "published", label: "Published" },
  { value: "rejected", label: "Rejected" },
  { value: "expired", label: "Expired" },
];

export function HomepageListingsAdminPage() {
  const [bucket, setBucket] = useState<HomepageAdminBucket>("pending");
  const [page, setPage] = useState(0);
  const queryClient = useQueryClient();
  const fetchListings = useServerFn(listAdminHomepageListingsCombined);
  const query = useQuery({
    queryKey: ["admin", "homepage-listings", bucket, page],
    queryFn: () => fetchListings({ data: { bucket, limit: PAGE_SIZE, offset: page * PAGE_SIZE } }),
    staleTime: 15_000,
  });
  const total = Number(query.data?.[0]?.total_count ?? 0);
  const pages = Math.ceil(total / PAGE_SIZE);

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 sm:p-6">
      <AdminTabs showHomepageListings />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">
            ChessManager administration
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            Homepage Listings
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Review tournament and event requests, then publish approved listings immediately or on a
            schedule. Approval alone never makes a listing public.
          </p>
        </div>
        <button
          type="button"
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border bg-background px-3 text-sm font-semibold disabled:opacity-50"
          onClick={() =>
            void queryClient.invalidateQueries({ queryKey: ["admin", "homepage-listings"] })
          }
          disabled={query.isFetching}
        >
          <RefreshCw
            className={query.isFetching ? "size-4 animate-spin" : "size-4"}
            aria-hidden="true"
          />
          Refresh
        </button>
      </header>

      <div className="flex flex-col gap-4">
        <div
          className="flex gap-2 overflow-x-auto border-b pb-2"
          role="tablist"
          aria-label="Homepage listing status"
        >
          {BUCKETS.map((item) => (
            <button
              type="button"
              key={item.value}
              role="tab"
              aria-selected={bucket === item.value}
              aria-controls="homepage-listings-panel"
              className={
                bucket === item.value
                  ? "shrink-0 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
                  : "shrink-0 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              }
              onClick={() => {
                setBucket(item.value);
                setPage(0);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>

        <section
          id="homepage-listings-panel"
          role="tabpanel"
          aria-label={BUCKETS.find((item) => item.value === bucket)?.label}
          className="flex flex-col gap-4"
        >
          {query.isPending ? (
            <p
              className="rounded-xl border bg-card p-5 text-sm text-muted-foreground"
              role="status"
            >
              Loading homepage listing requests…
            </p>
          ) : query.isError ? (
            <div className="rounded-xl border bg-card p-5" role="alert">
              <h2 className="font-semibold">Homepage listings are unavailable</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                {homepageListingErrorMessage(
                  query.error,
                  "Could not load homepage listings. Check administrator access and database configuration.",
                  "admin",
                )}
              </p>
            </div>
          ) : query.data.length === 0 ? (
            <div className="rounded-xl border border-dashed bg-card p-8 text-center">
              <h2 className="font-semibold">Nothing in this queue</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                There are no {BUCKETS.find((item) => item.value === bucket)?.label.toLowerCase()}{" "}
                right now.
              </p>
            </div>
          ) : (
            query.data.map((listing) => (
              <HomepageListingCard
                key={`${listing.target_type ?? "tournament"}-${listing.id}`}
                listing={listing}
                bucket={bucket}
              />
            ))
          )}
        </section>

        {pages > 1 ? (
          <nav
            className="flex flex-wrap items-center justify-center gap-4 text-sm text-muted-foreground"
            aria-label="Homepage listing pages"
          >
            <button
              type="button"
              className="rounded-lg border px-3 py-2 font-medium text-foreground disabled:opacity-50"
              onClick={() => setPage((current) => Math.max(0, current - 1))}
              disabled={page === 0 || query.isFetching}
            >
              Previous
            </button>
            <span aria-live="polite">
              Page {page + 1} of {pages} · {total} total
            </span>
            <button
              type="button"
              className="rounded-lg border px-3 py-2 font-medium text-foreground disabled:opacity-50"
              onClick={() => setPage((current) => Math.min(pages - 1, current + 1))}
              disabled={page >= pages - 1 || query.isFetching}
            >
              Next
            </button>
          </nav>
        ) : null}
      </div>
    </main>
  );
}
