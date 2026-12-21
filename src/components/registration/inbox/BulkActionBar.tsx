// Phase 2.5 — bulk actions.
//
// The status machine decides what a selection can do (`planBulkTransition`), so
// an action that would half-apply is reported before anything is sent.

import { Button } from "@/components/ui/button";
import { planBulkTransition, type DecoratedInboxRow } from "@/lib/registration/inbox";

export interface BulkActionBarProps {
  rows: readonly DecoratedInboxRow[];
  selected: ReadonlySet<string>;
  pending: boolean;
  onApprove: (ids: readonly string[]) => void;
  onReject: (ids: readonly string[]) => void;
  onExport: (ids: readonly string[]) => void;
  onDelete: (ids: readonly string[]) => void;
  onClear: () => void;
}

export function BulkActionBar({
  rows,
  selected,
  pending,
  onApprove,
  onReject,
  onExport,
  onDelete,
  onClear,
}: BulkActionBarProps) {
  const chosen = rows.filter((row) => selected.has(row.id));
  if (chosen.length === 0) return null;

  const ids = chosen.map((row) => row.id);
  const approvable = planBulkTransition(chosen, "approved").applicable;
  const rejectable = planBulkTransition(chosen, "rejected").applicable;

  return (
    <div
      role="region"
      aria-label="Bulk actions"
      className="bg-muted/60 sticky bottom-0 z-10 flex flex-wrap items-center gap-2 rounded-lg border p-3 backdrop-blur"
    >
      <p aria-live="polite" className="type-subheadline font-medium">
        {chosen.length} selected
      </p>
      <Button
        type="button"
        size="sm"
        className="min-h-11"
        disabled={pending || approvable.length === 0}
        onClick={() => onApprove(approvable)}
      >
        Approve {approvable.length > 0 ? `(${approvable.length})` : ""}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="min-h-11"
        disabled={pending || rejectable.length === 0}
        onClick={() => onReject(rejectable)}
      >
        Reject {rejectable.length > 0 ? `(${rejectable.length})` : ""}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="min-h-11"
        onClick={() => onExport(ids)}
      >
        Export CSV
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="min-h-11"
        disabled={pending}
        onClick={() => onDelete(ids)}
      >
        Delete
      </Button>
      <Button type="button" size="sm" variant="ghost" className="min-h-11" onClick={onClear}>
        Clear
      </Button>
    </div>
  );
}
