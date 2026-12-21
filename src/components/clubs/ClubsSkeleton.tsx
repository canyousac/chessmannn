// Clubs loading skeletons — mirror the real desktop table rows and mobile cards
// cell-for-cell so nothing shifts when clubs arrive. Presentation only.
import { Skeleton } from "@/components/ui/skeleton";
import { MobileCard } from "@/components/mobile/mobile-ui";
import { TableCell, TableRow } from "@/components/ui/table";

const NAME_WIDTHS = ["w-36", "w-28", "w-32", "w-24", "w-36", "w-20", "w-32", "w-28"];

export function ClubsTableSkeletonRows({ rows = 8 }: { rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, i) => (
        <TableRow key={i} aria-hidden className="hover:bg-transparent">
          <TableCell className="max-w-0 py-3">
            <span className="flex min-w-0 items-center gap-3">
              <Skeleton className="size-9 shrink-0 rounded-full" />
              <Skeleton className={`h-4 max-w-full ${NAME_WIDTHS[i % NAME_WIDTHS.length]}`} />
            </span>
          </TableCell>
          <TableCell>
            <Skeleton className="h-3.5 w-4" />
          </TableCell>
          <TableCell className="text-right">
            <Skeleton className="ml-auto h-4 w-5" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-20" />
          </TableCell>
          <TableCell className="text-right">
            <Skeleton className="ml-auto size-8 rounded-md" />
          </TableCell>
        </TableRow>
      ))}
    </>
  );
}

export function MobileClubsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <ul role="status" aria-busy="true" aria-label="Loading clubs" className="min-w-0 space-y-2.5">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="min-w-0">
          <MobileCard className="relative min-w-0">
            <div className="px-4 py-3.5">
              <div className="flex min-w-0 items-center gap-2.5 pr-9">
                <Skeleton className="size-8 shrink-0 rounded-full" />
                <Skeleton className={`h-4 ${NAME_WIDTHS[i % NAME_WIDTHS.length]}`} />
              </div>
              <Skeleton className="mt-1.5 h-3 w-2/3" />
              <div className="mt-3 flex items-center justify-between gap-2">
                <Skeleton className="h-5 w-20 rounded-full" />
                <Skeleton className="h-3 w-28" />
              </div>
            </div>
            <Skeleton className="absolute top-4 right-4 size-5 rounded-full" />
          </MobileCard>
        </li>
      ))}
    </ul>
  );
}
