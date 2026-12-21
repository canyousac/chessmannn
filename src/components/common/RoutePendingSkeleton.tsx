// In-frame route loading preview: keeps the workspace chrome visible and
// reserves the page shape instead of a full-screen splash.
import { CardListSkeleton, PageHeaderSkeleton } from "@/components/common/Skeletons";

export function RoutePendingSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6">
      <PageHeaderSkeleton />
      <CardListSkeleton count={4} label="Loading page" />
    </div>
  );
}

export function TournamentListPendingSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6">
      <PageHeaderSkeleton />
      <CardListSkeleton count={5} variant="tournament" label="Loading tournaments" />
    </div>
  );
}

export function RegistrationListPendingSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6">
      <PageHeaderSkeleton />
      <CardListSkeleton count={4} variant="registration" label="Loading registrations" />
    </div>
  );
}

export function PlayerListPendingSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6">
      <PageHeaderSkeleton />
      <CardListSkeleton count={8} variant="player" label="Loading players" />
    </div>
  );
}
