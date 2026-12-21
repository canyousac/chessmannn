// Phase 8.5 — the refund confirmation dialog.
//
// The organizer types an amount in rupees and a reason; the dialog converts the
// amount to integer minor units through `validateRefundAmountInput` and hands it
// up. It never calls the provider, never touches Supabase and never decides how
// much is refundable: the amount it pre-fills is the domain's remaining balance,
// and the server re-validates every field inside a locked transaction.

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  formatRefundAmount,
  refundAmountInputValue,
  validateRefundAmountInput,
  type RefundStatus,
  type RefundablePaymentFacts,
} from "@/lib/payment";

export interface RefundDialogProps {
  open: boolean;
  /** Domain facts of the payment being refunded; amount is in minor units. */
  payment: RefundablePaymentFacts;
  refunds: readonly { amount: number; status: RefundStatus }[];
  /** Integer minor units still refundable, derived by the domain. */
  remainingMinor: number;
  pending: boolean;
  /** Server-side failure message for the last attempt, if any. */
  errorMessage: string | null;
  onCancel: () => void;
  onConfirm: (input: { amountMinor: number; reason: string; internalNote: string | null }) => void;
}

export function RefundDialog({
  open,
  payment,
  refunds,
  remainingMinor,
  pending,
  errorMessage,
  onCancel,
  onConfirm,
}: RefundDialogProps) {
  const [amount, setAmount] = useState(() => refundAmountInputValue(remainingMinor));
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);

  // Reopening the dialog starts a clean request, pre-filled with a full refund.
  useEffect(() => {
    if (!open) return;
    setAmount(refundAmountInputValue(remainingMinor));
    setReason("");
    setNote("");
    setTouched(false);
  }, [open, remainingMinor]);

  if (!open) return null;

  const validation = validateRefundAmountInput(amount, payment, refunds);
  const reasonMissing = reason.trim() === "";
  const blocked = pending || !validation.ok || reasonMissing;
  const amountError = touched && !validation.ok ? validation.message : null;

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onCancel())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Refund payment</DialogTitle>
          <DialogDescription>
            Up to {formatRefundAmount(remainingMinor, payment.currency)} can be refunded. The
            payment stays verified and the registration is not changed by a refund.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="refund-amount">Refund amount ({payment.currency})</Label>
            <Input
              id="refund-amount"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(event) => {
                setTouched(true);
                setAmount(event.target.value);
              }}
              aria-invalid={amountError !== null}
              aria-describedby={amountError ? "refund-amount-error" : undefined}
            />
            {amountError ? (
              <p
                id="refund-amount-error"
                role="alert"
                className="text-destructive type-subheadline"
              >
                {amountError}
              </p>
            ) : (
              <p className="text-muted-foreground type-caption-1">
                Enter a smaller amount for a partial refund.
              </p>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor="refund-reason">Reason (required)</Label>
            <Textarea
              id="refund-reason"
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Why is this payment being refunded?"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="refund-note">Internal note (optional)</Label>
            <Textarea
              id="refund-note"
              rows={2}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Visible to organizers only"
            />
          </div>

          {errorMessage ? (
            <p role="alert" className="text-destructive type-subheadline">
              {errorMessage}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={pending}
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            type="button"
            className="min-h-11"
            disabled={blocked}
            onClick={() => {
              if (blocked || !validation.ok) return;
              onConfirm({
                amountMinor: validation.minor,
                reason: reason.trim(),
                internalNote: note.trim() === "" ? null : note.trim(),
              });
            }}
          >
            {pending ? "Refunding…" : "Confirm refund"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
