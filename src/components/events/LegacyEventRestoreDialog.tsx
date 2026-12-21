import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  LEGACY_EVENT_RESTORE_STATUSES,
  LEGACY_STATUS_REQUIRED_MESSAGE,
  type LegacyEventRestoreStatus,
} from "@/lib/archive/filter";

const LABELS: Record<LegacyEventRestoreStatus, { title: string; hint: string }> = {
  draft: { title: "Draft", hint: "Hidden from the public until you publish it." },
  published: { title: "Published", hint: "The public event page is visible." },
  completed: { title: "Completed", hint: "Visible publicly as a finished event." },
};

/**
 * Manual restore path for events archived by the legacy behavior: their
 * previous status was overwritten, so the organizer picks it. No default is
 * preselected, so nothing is published without an explicit choice.
 */
export function LegacyEventRestoreDialog({
  eventName,
  open,
  pending,
  onOpenChange,
  onConfirm,
}: {
  eventName: string | null;
  open: boolean;
  pending?: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (status: LegacyEventRestoreStatus) => void;
}) {
  const [choice, setChoice] = useState<LegacyEventRestoreStatus | "">("");
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setChoice("");
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Restore {eventName ?? "event"}</DialogTitle>
          <DialogDescription>{LEGACY_STATUS_REQUIRED_MESSAGE}</DialogDescription>
        </DialogHeader>
        <RadioGroup
          value={choice}
          onValueChange={(v) => setChoice(v as LegacyEventRestoreStatus)}
          aria-label="Status after restore"
        >
          {LEGACY_EVENT_RESTORE_STATUSES.map((s) => (
            <div key={s} className="flex items-start gap-3">
              <RadioGroupItem value={s} id={`legacy-restore-${s}`} className="mt-1" />
              <Label htmlFor={`legacy-restore-${s}`} className="flex flex-col items-start gap-0.5">
                <span>{LABELS[s].title}</span>
                <span className="text-xs font-normal text-muted-foreground">{LABELS[s].hint}</span>
              </Label>
            </div>
          ))}
        </RadioGroup>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!choice || pending} onClick={() => choice && onConfirm(choice)}>
            Restore
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
