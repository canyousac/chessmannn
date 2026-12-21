// Phase 3.5 — the payment inbox table.
//
// One page of server-paginated rows. Selection is keyboard reachable and the
// row action opens the review panel.

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatPaymentAmount,
  organizerPaymentMethodLabel,
  organizerPaymentStatusLabel,
} from "@/lib/payment";
import type { PaymentInboxRow } from "@/services/payment/paymentVerification.functions";

export interface PaymentTableProps {
  rows: readonly PaymentInboxRow[];
  selected: ReadonlySet<string>;
  activeId: string | null;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  onOpen: (id: string) => void;
  /** Cross-navigation back to the registration behind this payment. */
  onOpenRegistration?: (reference: string) => void;
}

export function PaymentTable({
  rows,
  selected,
  activeId,
  onToggle,
  onToggleAll,
  onOpen,
  onOpenRegistration,
}: PaymentTableProps) {
  // Phase 7.4 — gateway rows are settled by the provider, so they are never
  // part of a manual bulk decision. Selection is driven by `isGateway`, never
  // by status or by whether a screenshot exists.
  const selectableRows = rows.filter((row) => !row.isGateway);
  const allSelected =
    selectableRows.length > 0 && selectableRows.every((row) => selected.has(row.id));

  return (
    <Table>
      <caption className="sr-only">Submitted payments awaiting organizer review</caption>
      <TableHeader>
        <TableRow>
          <TableHead className="w-10">
            <Checkbox
              checked={allSelected}
              aria-label="Select all payments on this page"
              onCheckedChange={onToggleAll}
            />
          </TableHead>
          <TableHead>Registration</TableHead>
          <TableHead>Player</TableHead>
          <TableHead>Method</TableHead>
          <TableHead>Amount</TableHead>
          <TableHead>UTR</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Submitted</TableHead>
          <TableHead className="text-right">Review</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id} data-state={activeId === row.id ? "selected" : undefined}>
            <TableCell>
              {row.isGateway ? (
                <span className="text-muted-foreground type-caption-1" aria-hidden="true">
                  —
                </span>
              ) : (
                <Checkbox
                  checked={selected.has(row.id)}
                  aria-label={`Select payment for ${row.playerName}`}
                  onCheckedChange={() => onToggle(row.id)}
                />
              )}
            </TableCell>
            <TableCell className="font-mono type-caption-1">
              {row.registrationNumber ?? "—"}
            </TableCell>
            <TableCell>
              <span className="block font-medium">{row.playerName}</span>
              <span className="text-muted-foreground type-caption-1">
                {row.phone ?? "No phone"}
              </span>
            </TableCell>
            <TableCell className="type-caption-1">
              {organizerPaymentMethodLabel({ provider: row.provider, method: row.method })}
            </TableCell>
            <TableCell className="tabular-nums">
              {formatPaymentAmount(row.amount, row.currency)}
            </TableCell>
            <TableCell className="font-mono type-caption-1">{row.utr ?? "—"}</TableCell>
            <TableCell>
              {organizerPaymentStatusLabel(row.status, {
                provider: row.provider,
                method: row.method,
                reuploadRequestedAt: row.reuploadRequestedAt,
                hasScreenshot: row.hasScreenshot,
              })}
            </TableCell>
            <TableCell>
              <time dateTime={row.submittedAt}>
                {new Date(row.submittedAt).toLocaleDateString()}
              </time>
            </TableCell>
            <TableCell className="text-right">
              <div className="flex justify-end gap-2">
                {onOpenRegistration && row.registrationNumber ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-11"
                    onClick={() => onOpenRegistration(row.registrationNumber as string)}
                  >
                    Registration
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => onOpen(row.id)}
                >
                  Review
                </Button>
              </div>
            </TableCell>
          </TableRow>
        ))}
        {rows.length === 0 ? (
          <TableRow>
            <TableCell
              colSpan={10}
              className="text-muted-foreground py-8 text-center type-subheadline"
            >
              No payments match this view.
            </TableCell>
          </TableRow>
        ) : null}
      </TableBody>
    </Table>
  );
}
