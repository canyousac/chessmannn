// Elevated destructive confirmation: permanent, cascading deletion of an
// Event, Tournament or Registration form.
//
// Same presentation as the shared ConfirmDialog (ResponsiveDialog: bottom sheet
// below 640px, centered dialog from `sm` up, destructive button treatment), plus
// the typed confirmation required for irreversible cascade deletes: the
// destructive button stays disabled until the organizer types exactly `DELETE`.
//
// Presentation only — the caller still owns the mutation, permissions and
// toasts. While `busy` the input, Cancel and the destructive button are all
// disabled, which is what prevents a double submission.

import { useEffect, useId, useState, type ReactNode } from "react";

import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  PERMANENT_DELETE_KEYWORD,
  isPermanentDeleteConfirmed,
} from "@/lib/deletion/permanent-delete";

export interface PermanentDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** The record being deleted, shown verbatim so the scope is unambiguous. */
  targetName: string;
  /** What exactly will be deleted, in plain language. */
  description: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  /** Receives the exact typed confirmation, which the server re-validates. */
  onConfirm: (confirmation: string) => void;
}

export function PermanentDeleteDialog({
  open,
  onOpenChange,
  title,
  targetName,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  busy = false,
  onConfirm,
}: PermanentDeleteDialogProps) {
  const [value, setValue] = useState("");
  const inputId = useId();

  // Every opening starts from an empty confirmation; a previous `DELETE` must
  // never carry over into the next record.
  useEffect(() => {
    if (open) setValue("");
  }, [open]);

  const confirmed = isPermanentDeleteConfirmed(value);

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        if (busy && !next) return;
        onOpenChange(next);
      }}
      title={title}
      showCloseButton={false}
      description={
        <span className="block min-w-0 space-y-2 pr-1">
          <span className="block break-words font-semibold leading-5 text-text-primary">
            {targetName}
          </span>
          <span className="block leading-5">{description}</span>
        </span>
      }
      className="sm:max-w-md"
      footer={
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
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
            variant="destructive"
            className="min-h-11 sm:min-h-9"
            disabled={busy || !confirmed}
            loading={busy}
            onClick={() => {
              if (!isPermanentDeleteConfirmed(value)) return;
              onConfirm(value);
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div
        className="-mx-5 min-w-0 border-t border-separator px-5 pt-4 sm:-mx-6 sm:px-6"
        data-testid="permanent-delete-confirmation"
      >
        <div className="space-y-2">
          <Label htmlFor={inputId} className="type-body font-medium text-foreground">
            To confirm, type &quot;{PERMANENT_DELETE_KEYWORD}&quot;
          </Label>
          <Input
            id={inputId}
            value={value}
            placeholder={PERMANENT_DELETE_KEYWORD}
            disabled={busy}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="h-11 font-medium sm:h-10"
            onChange={(e) => setValue(e.target.value)}
          />
        </div>
      </div>
    </ResponsiveDialog>
  );
}
