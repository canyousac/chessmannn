import { useEffect, useMemo, useState } from "react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { validatePairingSet, type ManualPairingInput } from "@/services/round/rounds.schema";
import type { PairingRow } from "@/services/round/rounds.mappers";

const NONE = "__none__";

interface PlayerOption {
  id: string;
  name: string;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pairings: PairingRow[];
  players: PlayerOption[];
  submitting?: boolean;
  onSubmit: (pairings: ManualPairingInput[]) => void;
}

function toInputs(pairings: PairingRow[]): ManualPairingInput[] {
  return pairings.map((p, i) => ({
    board_number: i + 1,
    white_player_id: p.white_player_id ?? "",
    black_player_id: p.is_bye ? null : (p.black_player_id ?? null),
    is_bye: p.is_bye,
  }));
}

export function PairingEditorDialog({
  open,
  onOpenChange,
  pairings,
  players,
  submitting,
  onSubmit,
}: Props) {
  const [rows, setRows] = useState<ManualPairingInput[]>(() => toInputs(pairings));

  useEffect(() => {
    if (open) setRows(toInputs(pairings));
  }, [open, pairings]);

  const nameOf = useMemo(() => new Map(players.map((p) => [p.id, p.name])), [players]);
  const eligible = useMemo(() => new Set(players.map((p) => p.id)), [players]);

  const errors = useMemo(
    () =>
      validatePairingSet(
        rows.filter((r) => r.white_player_id),
        eligible,
      ),
    [rows, eligible],
  );

  const unassigned = useMemo(() => {
    const used = new Set<string>();
    for (const r of rows) {
      if (r.white_player_id) used.add(r.white_player_id);
      if (r.black_player_id) used.add(r.black_player_id);
    }
    return players.filter((p) => !used.has(p.id));
  }, [rows, players]);

  const patch = (i: number, next: Partial<ManualPairingInput>) =>
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...next } : r)));

  const renumber = (list: ManualPairingInput[]) =>
    list.map((r, i) => ({ ...r, board_number: i + 1 }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(900px,calc(100vw-2rem))] max-w-none">
        <DialogHeader>
          <DialogTitle>Edit pairings</DialogTitle>
          <DialogDescription>
            Swap players, renumber boards or assign the bye. Boards are renumbered from 1 on save.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          <div className="space-y-3">
            {rows.map((row, i) => (
              <div
                key={i}
                className="grid grid-cols-1 items-end gap-2 rounded border border-border p-3 sm:grid-cols-[3rem_1fr_1fr_auto]"
              >
                <div>
                  <Label className="type-caption-1">Board</Label>
                  <div className="pt-2 font-mono type-subheadline">{i + 1}</div>
                </div>

                <div>
                  <Label className="type-caption-1">White</Label>
                  <Select
                    value={row.white_player_id || NONE}
                    onValueChange={(v) => patch(i, { white_player_id: v === NONE ? "" : v })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select player" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>—</SelectItem>
                      {players.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label className="type-caption-1">{row.is_bye ? "Bye" : "Black"}</Label>
                  <Select
                    value={row.is_bye ? NONE : row.black_player_id || NONE}
                    onValueChange={(v) =>
                      patch(i, { black_player_id: v === NONE ? null : v, is_bye: false })
                    }
                    disabled={row.is_bye}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={row.is_bye ? "Bye board" : "Select player"} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>—</SelectItem>
                      {players.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={row.is_bye ? "default" : "outline"}
                    onClick={() =>
                      setRows((prev) =>
                        prev.map((r, idx) =>
                          idx === i
                            ? { ...r, is_bye: !r.is_bye, black_player_id: null }
                            : r.is_bye
                              ? { ...r, is_bye: false }
                              : r,
                        ),
                      )
                    }
                  >
                    Bye
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    onClick={() => setRows((prev) => renumber(prev.filter((_, idx) => idx !== i)))}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            ))}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setRows((prev) =>
                  renumber([
                    ...prev,
                    {
                      board_number: prev.length + 1,
                      white_player_id: "",
                      black_player_id: null,
                      is_bye: false,
                    },
                  ]),
                )
              }
            >
              Add board
            </Button>

            {unassigned.length > 0 ? (
              <p className="type-caption-1 text-muted-foreground">
                Not paired: {unassigned.map((p) => nameOf.get(p.id)).join(", ")}
              </p>
            ) : null}

            {errors.length > 0 ? (
              <ul className="list-disc space-y-1 rounded border border-destructive/40 bg-destructive/10 p-3 pl-6 type-subheadline text-destructive">
                {errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            ) : null}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={submitting || errors.length > 0 || rows.length === 0}
            onClick={() => onSubmit(renumber(rows))}
          >
            Save pairings
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
