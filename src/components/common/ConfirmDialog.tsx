// Shared product confirmation surface, replacing native `window.confirm()`.
//
// Presentation only: the caller keeps ownership of the mutation, payload,
// permission checks and toast/undo feedback. This component decides nothing
// beyond "the operator confirmed" / "the operator cancelled".
//
// Below 640px it renders as the existing bottom-sheet presentation via
// ResponsiveDialog; from `sm` up it is the existing centered dialog. Focus
// trapping and restoration come from Radix Dialog / Vaul, which return focus to
// the element that was focused before opening — the row-action trigger.

import type { ReactNode } from "react";

import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { Button } from "@/components/ui/button";

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** Copy that must make the scope of the action unambiguous. */
  description: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /**
   * `destructive` is reserved for genuinely destructive, irreversible actions
   * (permanent delete). Reversible, scoped actions use the default treatment.
   */
  tone?: "default" | "destructive";
  busy?: boolean;
  /**
   * When false the dialog stays open after confirming, so the caller can close
   * it only once its mutation succeeded (and keep it open on failure).
   */
  closeOnConfirm?: boolean;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  tone = "default",
  busy = false,
  closeOnConfirm = true,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        if (busy && !next) return;
        onOpenChange(next);
      }}
      title={title}
      description={description}
      className="sm:max-w-md"
    >
      <div className="flex flex-col-reverse gap-2 pb-1 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="outline"
          className="min-h-11 sm:min-h-9"
          disabled={busy}
          onClick={() => onOpenChange(false)}
        >
          {cancelLabel}
        </Button>
        <Button
          type="button"
          variant={tone === "destructive" ? "destructive" : "default"}
          className="min-h-11 sm:min-h-9"
          disabled={busy}
          loading={busy}
          onClick={() => {
            onConfirm();
            if (closeOnConfirm) onOpenChange(false);
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </ResponsiveDialog>
  );
}
