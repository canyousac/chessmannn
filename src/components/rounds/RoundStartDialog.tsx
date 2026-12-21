import { useState } from "react";
import { Timer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { roundStartMinutesSchema } from "@/services/round/auto-start";

interface Props {
  roundNumber: number;
  busy: boolean;
  onDismiss: () => void;
  onSchedule: (minutes: number) => void;
  onStartNow: () => void;
}

export function RoundStartDialog(props: Props) {
  const [choice, setChoice] = useState<5 | 10 | "custom">(5);
  const [custom, setCustom] = useState("15");
  const minutes = choice === "custom" ? Number(custom) : choice;
  const valid = roundStartMinutesSchema.safeParse(minutes).success;
  return (
    <Dialog open onOpenChange={(open) => !open && !props.busy && props.onDismiss()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Timer className="size-5" />
            Round {props.roundNumber} start
          </DialogTitle>
          <DialogDescription>Pairings are published. Start the round after:</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Start delay">
          {([5, 10, "custom"] as const).map((value) => (
            <Button
              key={value}
              variant={choice === value ? "default" : "outline"}
              aria-pressed={choice === value}
              disabled={props.busy}
              onClick={() => setChoice(value)}
            >
              {value === "custom" ? "Custom" : `${value} min`}
            </Button>
          ))}
        </div>
        {choice === "custom" ? (
          <div className="space-y-2">
            <Label htmlFor="round-start-minutes">Minutes after publishing</Label>
            <Input
              id="round-start-minutes"
              type="number"
              min={1}
              max={10080}
              step={1}
              value={custom}
              disabled={props.busy}
              onChange={(event) => setCustom(event.target.value)}
              aria-invalid={!valid}
            />
            {!valid ? (
              <p className="type-caption-1 text-destructive">
                Enter a whole number from 1 to 10,080.
              </p>
            ) : null}
          </div>
        ) : null}
        <DialogFooter className="flex-wrap gap-2">
          <Button variant="ghost" disabled={props.busy} onClick={props.onStartNow}>
            Start now
          </Button>
          <Button disabled={!valid} loading={props.busy} onClick={() => props.onSchedule(minutes)}>
            Schedule start
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
