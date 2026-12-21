// Phase 6.1 — the check-in console list.
//
// Columns follow the desk workflow: Player, Reg. ID, Status, Check-in time,
// Action. Presentation only: eligibility, badges and duplicate prevention all
// come from the pure attendance domain, and bulk selection is unchanged.
//
// Responsive representation (no horizontal scrolling as the primary answer):
//   <640px  → board-style player cards
//   640px+  → table, reduced to Player / Status / Checked in / Action
//   1024px+ → the fuller table, adding Reg. ID

import { MoreVertical } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { AttendanceRow } from "@/lib/checkin/attendance";
import {
  ATTENDANCE_STATE_LABELS,
  attendanceState,
  formatCheckedInAt,
  isSelectable,
} from "@/lib/checkin/attendance";
import { initials } from "@/lib/checkin/roster";
import { methodLabel } from "@/lib/checkin/timeline";
import { cn } from "@/lib/utils";

/** Subtle, theme-token status pills — never hardcoded colours. */
const STATE_STYLES: Readonly<Record<string, string>> = {
  checked_in: "border-transparent bg-bg-success text-text-success",
  pending: "border-transparent bg-bg-warning text-text-warning",
  payment_pending: "border-transparent bg-bg-warning text-text-warning",
  cancelled: "border-transparent bg-bg-danger text-text-danger",
};

export interface CheckInTableProps {
  rows: AttendanceRow[];
  /** 1-based index of the first row, for the `#` column. */
  startIndex: number;
  selectedIds: ReadonlySet<string>;
  onToggleSelected: (registrationId: string) => void;
  onToggleAllVisible: () => void;
  /** Visible rows a bulk action could target — drives the header checkbox. */
  selectableVisibleIds: string[];
  onCheckIn: (row: AttendanceRow) => void;
  /** Opens the attendance record (time, method, undo). */
  onViewDetails: (row: AttendanceRow) => void;
  /** Desk closed → manual check-in is not offered (server stays authoritative). */
  checkInDisabled?: boolean;
}

function StatusPill({ row }: { row: AttendanceRow }) {
  const state = attendanceState(row);
  return (
    <Badge
      variant="outline"
      className={cn(
        "gap-1 rounded-full px-2.5 py-0.5 type-caption-2 font-medium",
        STATE_STYLES[state] ?? "",
      )}
      data-state={state}
    >
      {ATTENDANCE_STATE_LABELS[state]}
    </Badge>
  );
}

function RowActionCell({
  row,
  onCheckIn,
  onViewDetails,
  checkInDisabled,
  /** Mobile cards need ≥44px hit areas; the dense table keeps its size. */
  touch = false,
}: {
  row: AttendanceRow;
  onCheckIn: (row: AttendanceRow) => void;
  onViewDetails: (row: AttendanceRow) => void;
  checkInDisabled: boolean;
  touch?: boolean;
}) {
  const selectable = isSelectable(row);
  return (
    <div className="flex items-center justify-end gap-1">
      {row.checked_in ? null : (
        <Button
          size="sm"
          variant="outline"
          className={touch ? "min-h-11 px-4" : "h-8"}
          disabled={!selectable || checkInDisabled}
          onClick={() => onCheckIn(row)}
        >
          Check In
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon"
            variant="ghost"
            className={touch ? "size-11" : "size-8"}
            aria-label={`Actions for ${row.full_name}`}
          >
            <MoreVertical className="size-4" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onViewDetails(row)}>View details</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function CheckInTable({
  rows,
  startIndex,
  selectedIds,
  onToggleSelected,
  onToggleAllVisible,
  selectableVisibleIds,
  onCheckIn,
  onViewDetails,
  checkInDisabled = false,
}: CheckInTableProps) {
  const allSelected =
    selectableVisibleIds.length > 0 && selectableVisibleIds.every((id) => selectedIds.has(id));
  const someSelected = selectableVisibleIds.some((id) => selectedIds.has(id));

  return (
    <div>
      {/* Tablet / desktop: operational table. Reg. ID appears from `lg`. */}
      <div className="hidden sm:block">
        <Table className="type-footnote">
          <TableHeader>
            <TableRow className="bg-muted/50 [&>th]:h-8 [&>th]:text-xs">
              <TableHead className="w-10">
                <Checkbox
                  aria-label="Select all eligible players"
                  checked={allSelected ? true : someSelected ? "indeterminate" : false}
                  disabled={selectableVisibleIds.length === 0}
                  onCheckedChange={onToggleAllVisible}
                />
              </TableHead>
              <TableHead>Player</TableHead>
              <TableHead className="hidden w-[14%] lg:table-cell">Reg. ID</TableHead>
              <TableHead className="w-[16%]">Status</TableHead>
              <TableHead className="w-[18%]">Checked in</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow
                key={row.registration_id}
                data-state={attendanceState(row)}
                tabIndex={0}
                className="outline-none [&>td]:py-1.5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <TableCell>
                  <Checkbox
                    aria-label={`Select ${row.full_name}`}
                    checked={selectedIds.has(row.registration_id)}
                    disabled={!isSelectable(row)}
                    onCheckedChange={() => onToggleSelected(row.registration_id)}
                  />
                </TableCell>
                <TableCell>
                  <div className="min-w-0">
                    <div className="truncate type-subheadline font-medium">{row.full_name}</div>
                    <div className="truncate type-caption-1 text-muted-foreground">
                      <span className="lg:hidden">
                        {row.registration_number ?? row.phone ?? row.section ?? "—"}
                      </span>
                      <span className="hidden lg:inline">{row.phone ?? row.section ?? "—"}</span>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="hidden font-mono type-caption-1 text-muted-foreground lg:table-cell">
                  {row.registration_number ?? "—"}
                </TableCell>
                <TableCell>
                  <StatusPill row={row} />
                </TableCell>
                <TableCell className="type-caption-1 tabular-nums text-muted-foreground">
                  {formatCheckedInAt(row.checked_in_at)}
                </TableCell>
                <TableCell className="text-right">
                  <RowActionCell
                    row={row}
                    onCheckIn={onCheckIn}
                    onViewDetails={onViewDetails}
                    checkInDisabled={checkInDisabled}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Mobile: compact cards — never a horizontally scrolling table. */}
      <ul className="divide-y divide-border sm:hidden" aria-label="Players">
        {rows.map((row, index) => (
          <li
            key={row.registration_id}
            className="space-y-1.5 px-3 py-2"
            data-state={attendanceState(row)}
          >
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="grid size-9 shrink-0 place-items-center rounded-full bg-muted type-caption-1 font-semibold text-muted-foreground"
                  aria-hidden
                >
                  {initials(row.full_name)}
                </span>
                <div className="min-w-0">
                  <p className="truncate type-subheadline font-medium">
                    <span className="mr-1 type-caption-1 text-muted-foreground tabular-nums">
                      {startIndex + index}
                    </span>
                    {row.full_name}
                  </p>
                  <p className="truncate font-mono type-caption-1 text-muted-foreground">
                    {row.registration_number ?? "—"}
                  </p>
                </div>
              </div>
              <StatusPill row={row} />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
              <p className="min-w-0 truncate type-caption-1 text-muted-foreground">
                {methodLabel(row.method)} · {formatCheckedInAt(row.checked_in_at)}
              </p>
              <RowActionCell
                row={row}
                onCheckIn={onCheckIn}
                onViewDetails={onViewDetails}
                checkInDisabled={checkInDisabled}
                touch
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
