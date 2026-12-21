import { PublicResultsHeader } from "@/components/public/PublicResultsHeader";
import { Skeleton } from "@/components/ui/skeleton";

/** Page-shaped placeholder so spectators never see a blank screen while data loads. */
export function PublicTournamentSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading tournament"
      className="public-ui bg-background text-foreground flex min-h-screen flex-col"
    >
      <PublicResultsHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 sm:px-6">
        <Skeleton className="h-4 w-56" />
        <Skeleton className="h-12 w-64 max-w-full" />
        <div className="grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
        </div>
        <div className="flex gap-3">
          <Skeleton className="h-11 w-28 rounded-full" />
          <Skeleton className="h-11 w-28 rounded-full" />
          <Skeleton className="h-11 w-28 rounded-full" />
        </div>
        <Skeleton className="h-12 w-full rounded-full" />
        <div className="space-y-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-xl" />
          ))}
        </div>
      </main>
    </div>
  );
}
