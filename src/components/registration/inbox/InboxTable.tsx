// Phase 2.5 — desktop data grid.
//
// Rows arrive already decorated by the engine (badges, priority, reference and
// derived waiting-list position). Selection state lives in the page.

import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { DecoratedInboxRow, InboxSortField } from "@/lib/registration/inbox";

import { InboxBadges, StatusBadge } from "./InboxBadges";
import { ReviewSplitButton } from "./ReviewSplitButton";

export interface InboxTableProps {
  rows: readonly DecoratedInboxRow[];
  selected: ReadonlySet<string>;
  activeId: string | null;
  sort: InboxSortField;
  direction: "asc" | "desc";
  onSort: (field: InboxSortField) => void;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  onOpen: (id: string) => void;
  /** Cross-navigation: open the payment review for this row. */
  onOpenPayment?: (reference: string) => void;
  /** Open the registration detail focused on the timeline. */
  onOpenTimeline?: (id: string) => void;
  /** Paid tournaments default the primary action to Payment Review. */
  paymentFirst?: boolean;
}

const COLUMNS: readonly { field: InboxSortField; label: string }[] = [
  { field: "sequence", label: "Registration" },
  { field: "full_name", label: "Player" },
  { field: "submitted_at", label: "Submitted" },
  { field: "status", label: "Status" },
];

export function InboxTable({
  rows,
  selected,
  activeId,
  sort,
  direction,
  onSort,
  onToggle,
  onToggleAll,
  onOpen,
  onOpenPayment,
  onOpenTimeline,
  paymentFirst = false,
}: InboxTableProps) {
  const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.id));

  return (
    <Table>
      <caption className="sr-only">
        Incoming registrations. Use the buttons in each row to review a registration.
      </caption>
      <TableHeader>
        <TableRow>
          <TableHead className="w-10">
            <Checkbox
              checked={allSelected}
              aria-label={allSelected ? "Clear selection" : "Select all on this page"}
              onCheckedChange={onToggleAll}
            />
          </TableHead>
          {COLUMNS.map((column) => (
            <TableHead key={column.field} aria-sort={sortState(sort, direction, column.field)}>
              <button
                type="button"
                className="focus-visible:ring-ring inline-flex items-center gap-1 rounded focus-visible:ring-2 focus-visible:outline-none"
                onClick={() => onSort(column.field)}
              >
                {column.label}
                {sort === column.field ? (
                  <span aria-hidden="true">{direction === "asc" ? "↑" : "↓"}</span>
                ) : null}
              </button>
            </TableHead>
          ))}
          <TableHead>Capacity</TableHead>
          <TableHead>Duplicate</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id} data-state={activeId === row.id ? "selected" : undefined}>
            <TableCell>
              <Checkbox
                checked={selected.has(row.id)}
                aria-label={`Select ${row.full_name}`}
                onCheckedChange={() => onToggle(row.id)}
              />
            </TableCell>
            <TableCell className="font-mono type-caption-1">{row.reference}</TableCell>
            <TableCell>
              <div className="space-y-1">
                <p className="font-medium">{row.full_name}</p>
                <p className="text-muted-foreground type-caption-1">
                  {[row.email, row.phone, row.club].filter(Boolean).join(" · ") ||
                    "No contact details"}
                </p>
                <InboxBadges badges={row.badges} />
              </div>
            </TableCell>
            <TableCell className="type-subheadline">
              <time dateTime={row.submitted_at}>{new Date(row.submitted_at).toLocaleString()}</time>
            </TableCell>
            <TableCell>
              <StatusBadge status={row.status} paymentStatus={row.payment_status} />
            </TableCell>
            <TableCell className="type-subheadline">
              {row.waitlist_position === null ? "Seat" : `Waitlist #${row.waitlist_position}`}
            </TableCell>
            <TableCell className="type-subheadline tabular-nums">
              {row.duplicate_score === null || row.duplicate_score === 0
                ? "—"
                : `${row.duplicate_score.toFixed(2)} ${row.duplicate_confidence ?? ""}`.trim()}
            </TableCell>
            <TableCell className="text-right">
              <ReviewSplitButton
                row={row}
                paymentFirst={paymentFirst}
                onOpen={onOpen}
                {...(onOpenPayment ? { onOpenPayment } : {})}
                {...(onOpenTimeline ? { onOpenTimeline } : {})}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function sortState(
  sort: InboxSortField,
  direction: "asc" | "desc",
  field: InboxSortField,
): "ascending" | "descending" | "none" {
  if (sort !== field) return "none";
  return direction === "asc" ? "ascending" : "descending";
}
