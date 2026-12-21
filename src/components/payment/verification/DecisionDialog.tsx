// Phase 3.5 — the decision dialog.
//
// Rejections and re-upload requests require a reason; approval does not. That
// rule comes from `evaluatePaymentDecision().requiresNote`.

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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PAYMENT_DECISION_LABELS, type PaymentDecision } from "@/lib/payment";

export interface DecisionDialogProps {
  decision: PaymentDecision | null;
  count: number;
  requiresNote: boolean;
  pending: boolean;
  onCancel: () => void;
  onConfirm: (note: string | null) => void;
}

export function DecisionDialog({
  decision,
  count,
  requiresNote,
  pending,
  onCancel,
  onConfirm,
}: DecisionDialogProps) {
  const [note, setNote] = useState("");

  useEffect(() => {
    if (decision) setNote("");
  }, [decision]);

  if (!decision) return null;
  const blocked = requiresNote && note.trim() === "";

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onCancel())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{PAYMENT_DECISION_LABELS[decision]}</DialogTitle>
          <DialogDescription>
            {count} payment{count === 1 ? "" : "s"} will be updated. Manual verification is the
            source of truth.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="decision-note">Reason {requiresNote ? "(required)" : "(optional)"}</Label>
          <Textarea
            id="decision-note"
            rows={3}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Shared with the registrant where relevant"
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" className="min-h-11" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            className="min-h-11"
            disabled={pending || blocked}
            onClick={() => onConfirm(note.trim() === "" ? null : note.trim())}
          >
            Confirm
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
