// Phase 2.6 — duplicate resolution dialog (ADR-0027 §9).
//
// The dialog owns no rules. Which actions exist and whether they are legal from
// the current status comes from `duplicateResolutionOptions` (which asks the
// Phase 2.2 status machine); the note/target requirements and the final
// validation come from `planDuplicateResolution` — the same function the
// `resolveDuplicate` server function re-runs before it writes anything.

import { useEffect, useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import {
  duplicateMatchViews,
  duplicateResolutionOption,
  duplicateResolutionOptions,
  planDuplicateResolution,
  type DuplicateResolutionAction,
} from "@/lib/registration/duplicate-resolution";
import type { StoredDuplicateReport } from "@/lib/registration/inbox";
import type { RegistrationStatus } from "@/lib/registration/status";

export interface DuplicateResolutionSubmit {
  action: DuplicateResolutionAction;
  note: string | null;
  mergeInto: string | null;
}

export interface DuplicateResolutionDialogProps {
  open: boolean;
  report: StoredDuplicateReport | null;
  status: RegistrationStatus;
  registrationName: string;
  pending: boolean;
  onOpenChange: (open: boolean) => void;
  onResolve: (input: DuplicateResolutionSubmit) => void;
}

export function DuplicateResolutionDialog({
  open,
  report,
  status,
  registrationName,
  pending,
  onOpenChange,
  onResolve,
}: DuplicateResolutionDialogProps) {
  const options = useMemo(() => duplicateResolutionOptions(status), [status]);
  const matches = useMemo(() => (report ? duplicateMatchViews(report) : []), [report]);

  const firstAvailable = options.find((option) => option.available)?.action ?? "keep_both";
  const [action, setAction] = useState<DuplicateResolutionAction>(firstAvailable);
  const [note, setNote] = useState("");
  const [mergeInto, setMergeInto] = useState<string>(matches[0]?.candidateId ?? "");

  useEffect(() => {
    if (!open) return;
    setAction(firstAvailable);
    setNote("");
    setMergeInto(matches[0]?.candidateId ?? "");
  }, [open, firstAvailable, matches]);

  const selected = duplicateResolutionOption(status, action);
  const plan = planDuplicateResolution({ action, status, note, mergeInto });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Resolve duplicate</DialogTitle>
          <DialogDescription>
            {registrationName} was flagged against{" "}
            {matches.length === 1 ? "an earlier registration" : `${matches.length} registrations`}.
            Choose how to resolve it — the decision is recorded on the timeline.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          {matches.length > 0 ? (
            <ul className="space-y-2 rounded-md border p-3 type-subheadline">
              {matches.map((match) => (
                <li key={match.candidateId} className="flex flex-wrap items-center gap-2">
                  <span className="font-mono type-caption-1">{match.candidateId.slice(0, 8)}</span>
                  <Badge variant="secondary" className="capitalize">
                    {match.confidence}
                  </Badge>
                  <span className="text-muted-foreground type-caption-1 tabular-nums">
                    score {match.score.toFixed(2)}
                  </span>
                  <span className="text-muted-foreground w-full type-caption-1">
                    {match.reason}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}

          <RadioGroup
            value={action}
            onValueChange={(next) => setAction(next as DuplicateResolutionAction)}
            aria-label="Resolution"
            className="gap-3"
          >
            {options.map((option) => (
              <div key={option.action} className="flex items-start gap-3">
                <RadioGroupItem
                  id={`duplicate-action-${option.action}`}
                  value={option.action}
                  disabled={!option.available || pending}
                  className="mt-1"
                />
                <Label
                  htmlFor={`duplicate-action-${option.action}`}
                  className="flex flex-col items-start gap-0.5 font-normal"
                >
                  <span className="font-medium">{option.label}</span>
                  <span className="text-muted-foreground type-caption-1">
                    {option.available
                      ? option.description
                      : (option.unavailableReason ?? "This action is not allowed.")}
                  </span>
                </Label>
              </div>
            ))}
          </RadioGroup>

          {selected.requiresTarget ? (
            <div className="space-y-2">
              <Label>Merge into</Label>
              <RadioGroup value={mergeInto} onValueChange={setMergeInto} className="gap-2">
                {matches.map((match) => (
                  <div key={match.candidateId} className="flex items-center gap-3">
                    <RadioGroupItem
                      id={`duplicate-target-${match.candidateId}`}
                      value={match.candidateId}
                      disabled={pending}
                    />
                    <Label
                      htmlFor={`duplicate-target-${match.candidateId}`}
                      className="font-mono type-caption-1 font-normal"
                    >
                      {match.candidateId.slice(0, 8)} · {match.confidence}
                    </Label>
                  </div>
                ))}
              </RadioGroup>
              <p className="text-muted-foreground type-caption-1">
                The earlier registration keeps every answer it already has and only gains the ones
                it is missing.
              </p>
            </div>
          ) : null}

          {selected.requiresNote ? (
            <div className="space-y-1">
              <Label htmlFor="duplicate-note">Reason</Label>
              <Textarea
                id="duplicate-note"
                required
                maxLength={1000}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Duplicate of an earlier entry…"
              />
            </div>
          ) : null}

          {!plan.ok && plan.error !== null ? (
            <p className="text-destructive type-subheadline" role="status">
              {plan.error}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            className="min-h-11"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            className="min-h-11"
            variant={selected.destructive ? "destructive" : "default"}
            disabled={!plan.ok || pending}
            onClick={() => onResolve({ action, note: plan.note, mergeInto: plan.mergeInto })}
          >
            {pending ? "Resolving…" : selected.label}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
