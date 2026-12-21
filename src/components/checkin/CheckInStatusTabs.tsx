// Phase 6.1 — compact segmented status counts (replaces the dashboard cards).
//
// Counts come from the loaded roster via `statusTabs`; selecting a tab writes
// the existing `filter` field of the attendance query.

import { Button } from "@/components/ui/button";
import type { AttendanceFilter } from "@/lib/checkin/attendance";
import type { StatusTab } from "@/lib/checkin/roster";
import { cn } from "@/lib/utils";

/** Status colours mirror the roster pills: green / amber / red. */
const TAB_TONES: Readonly<Record<string, string>> = {
  all: "text-text-secondary hover:text-foreground",
  checked_in: "text-text-success hover:text-text-success",
  pending: "text-text-warning hover:text-text-warning",
  cancelled: "text-text-danger hover:text-text-danger",
};

export interface CheckInStatusTabsProps {
  tabs: StatusTab[];
  active: AttendanceFilter;
  onChange: (filter: AttendanceFilter) => void;
}

export function CheckInStatusTabs({ tabs, active, onChange }: CheckInStatusTabsProps) {
  return (
    <div
      role="tablist"
      aria-label="Check-in status"
      className="flex flex-wrap items-center gap-5 border-b border-hairline"
    >
      {tabs.map((tab) => {
        const selected = tab.filter === active;
        return (
          <Button
            key={tab.filter}
            type="button"
            role="tab"
            aria-selected={selected}
            variant="ghost"
            size="sm"
            className={cn(
              "h-9 rounded-none border-b-2 border-transparent px-0 type-footnote font-normal hover:bg-transparent",
              selected
                ? "border-foreground font-medium text-foreground hover:text-foreground"
                : TAB_TONES[tab.filter],
            )}
            onClick={() => onChange(tab.filter)}
          >
            {tab.label}
            <span
              className={cn(
                "ml-1.5 type-caption-1 tabular-nums",
                selected ? "text-text-muted" : "opacity-80",
              )}
            >
              {tab.count}
            </span>
          </Button>
        );
      })}
    </div>
  );
}
