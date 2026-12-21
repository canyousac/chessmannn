import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  PLAYOFF_PURPOSES,
  PLAYOFF_PURPOSE_LABELS,
  type PlayoffCandidate,
  type PlayoffPurpose,
} from "@/services/playoffs/playoffs.types";
import { MAX_PLAYOFF_PLAYERS, MIN_PLAYOFF_PLAYERS } from "@/services/playoffs/bracket-builder";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidates: PlayoffCandidate[];
  submitting?: boolean;
  onSubmit: (input: {
    name: string;
    purpose: PlayoffPurpose;
    player_ids: string[];
    notes?: string;
  }) => void;
}

/**
 * Playoff setup: the players tied for first are preselected, and the organizer
 * may add or remove players (2–8). Seeding follows the standings order.
 */
export function CreatePlayoffDialog({
  open,
  onOpenChange,
  candidates,
  submitting,
  onSubmit,
}: Props) {
  const [selected, setSelected] = useState<string[]>([]);
  const [name, setName] = useState("Playoff");
  const [purpose, setPurpose] = useState<PlayoffPurpose>("champion");
  const [notes, setNotes] = useState("");

  const tied = useMemo(
    () => candidates.filter((c) => c.tied_for_first).map((c) => c.player_id),
    [candidates],
  );

  useEffect(() => {
    if (open)
      setSelected(tied.length >= MIN_PLAYOFF_PLAYERS ? tied.slice(0, MAX_PLAYOFF_PLAYERS) : []);
  }, [open, tied]);

  const ordered = useMemo(
    () => candidates.filter((c) => selected.includes(c.player_id)).sort((a, b) => a.rank - b.rank),
    [candidates, selected],
  );
  const invalid = ordered.length < MIN_PLAYOFF_PLAYERS || ordered.length > MAX_PLAYOFF_PLAYERS;

  const toggle = (playerId: string) =>
    setSelected((prev) =>
      prev.includes(playerId) ? prev.filter((id) => id !== playerId) : [...prev, playerId],
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Create playoff</DialogTitle>
          <DialogDescription>
            Single elimination between {MIN_PLAYOFF_PLAYERS}–{MAX_PLAYOFF_PLAYERS} players. Playoff
            results never change the tournament standings.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          <div className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="playoff-name">Name</Label>
                <Input
                  id="playoff-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Playoff"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="playoff-purpose">Purpose</Label>
                <Select value={purpose} onValueChange={(v) => setPurpose(v as PlayoffPurpose)}>
                  <SelectTrigger id="playoff-purpose">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PLAYOFF_PURPOSES.map((p) => (
                      <SelectItem key={p} value={p}>
                        {PLAYOFF_PURPOSE_LABELS[p]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="playoff-notes">Notes (optional)</Label>
              <Input
                id="playoff-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Blitz tiebreak, 5+3"
              />
            </div>

            <fieldset className="space-y-2">
              <legend className="type-subheadline font-medium">
                Players ({ordered.length} selected)
              </legend>
              <ul className="divide-y divide-border rounded-md border border-border">
                {candidates.length === 0 ? (
                  <li className="p-3 type-subheadline text-muted-foreground">
                    No standings available for this tournament yet.
                  </li>
                ) : (
                  candidates.map((c) => {
                    const seed = ordered.findIndex((o) => o.player_id === c.player_id) + 1;
                    return (
                      <li
                        key={c.player_id}
                        className="flex items-center gap-3 p-2.5 type-subheadline"
                      >
                        <Checkbox
                          id={`cand-${c.player_id}`}
                          checked={selected.includes(c.player_id)}
                          onCheckedChange={() => toggle(c.player_id)}
                        />
                        <Label htmlFor={`cand-${c.player_id}`} className="flex-1 font-normal">
                          <span className="text-muted-foreground">{c.rank}.</span> {c.name}
                          <span className="ml-2 type-caption-1 text-muted-foreground">
                            {c.score} pts{c.tied_for_first ? " · tied for first" : ""}
                          </span>
                        </Label>
                        {seed > 0 && (
                          <span className="type-caption-1 text-muted-foreground">seed #{seed}</span>
                        )}
                      </li>
                    );
                  })
                )}
              </ul>
              {invalid && (
                <p className="type-caption-1 text-destructive">
                  Select between {MIN_PLAYOFF_PLAYERS} and {MAX_PLAYOFF_PLAYERS} players.
                </p>
              )}
            </fieldset>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={invalid || submitting}
            onClick={() =>
              onSubmit({
                name: name.trim() || "Playoff",
                purpose,
                player_ids: ordered.map((c) => c.player_id),
                notes: notes.trim() || undefined,
              })
            }
          >
            {submitting ? "Creating…" : "Create bracket"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
