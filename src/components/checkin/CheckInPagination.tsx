// Phase 6.1 — compact roster pagination (‹ 1 2 3 … 32 ›).

import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { pageTokens } from "@/lib/checkin/roster";
import { cn } from "@/lib/utils";

export interface CheckInPaginationProps {
  page: number;
  pageCount: number;
  from: number;
  to: number;
  total: number;
  onPageChange: (page: number) => void;
}

export function CheckInPagination({
  page,
  pageCount,
  from,
  to,
  total,
  onPageChange,
}: CheckInPaginationProps) {
  return (
    <nav
      aria-label="Player list pages"
      className="grid grid-cols-1 items-center gap-2 border-t border-border px-3 py-2 sm:grid-cols-[minmax(0,1fr)_auto]"
    >
      <p className="type-caption-1 text-muted-foreground">
        Showing {from} to {to} of {total} player{total === 1 ? "" : "s"}
      </p>
      <div className="flex flex-wrap items-center justify-start gap-1 sm:justify-end">
        <Button
          type="button"
          size="icon"
          variant="outline"
          className="size-9"
          aria-label="Previous page"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </Button>
        {pageTokens(page, pageCount).map((token, index) =>
          token === null ? (
            <span
              key={`gap-${index}`}
              className="px-1 type-caption-1 text-muted-foreground"
              aria-hidden
            >
              …
            </span>
          ) : (
            <Button
              key={token}
              type="button"
              size="icon"
              variant={token === page ? "default" : "outline"}
              className={cn("size-9 tabular-nums")}
              aria-label={`Page ${token}`}
              aria-current={token === page ? "page" : undefined}
              onClick={() => onPageChange(token)}
            >
              {token}
            </Button>
          ),
        )}
        <Button
          type="button"
          size="icon"
          variant="outline"
          className="size-9"
          aria-label="Next page"
          disabled={page >= pageCount}
          onClick={() => onPageChange(page + 1)}
        >
          <ChevronRight className="size-4" aria-hidden />
        </Button>
      </div>
    </nav>
  );
}
