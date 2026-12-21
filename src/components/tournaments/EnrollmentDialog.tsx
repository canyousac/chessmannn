import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PlayerPicker } from "@/components/clubs/PlayerPicker";
import { listClubs } from "@/services/club/clubGroups.functions";
import { listSourceTournaments } from "@/services/club/enrollmentSources.functions";
import { planEnrollment } from "@/services/club/enrollment-sources";
import type { EnrollmentSourceKind, LastEnrollmentSource } from "@/services/club/clubs.types";

const STORAGE_KEY = "gambit.enrollment.last-source";

export function readLastEnrollmentSource(): LastEnrollmentSource | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as LastEnrollmentSource) : null;
  } catch {
    return null;
  }
}

export function writeLastEnrollmentSource(value: LastEnrollmentSource) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    /* storage unavailable — remembering the source is best effort */
  }
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tournamentId: string;
  enrolledIds: Set<string>;
  onSubmit: (ids: string[]) => Promise<void> | void;
  submitting?: boolean;
  /** Source the dialog opens on (chosen from the split button). */
  initialSource?: EnrollmentSourceKind;
}

export function EnrollmentDialog({
  open,
  onOpenChange,
  tournamentId,
  enrolledIds,
  onSubmit,
  submitting,
  initialSource = "all",
}: Props) {
  const listsFn = useServerFn(listClubs);
  const tournamentsFn = useServerFn(listSourceTournaments);

  const [source, setSource] = useState<EnrollmentSourceKind>(initialSource);
  const [clubId, setClubId] = useState<string | null>(null);
  const [prevTournamentId, setPrevTournamentId] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const lists = useQuery({
    queryKey: ["clubs"],
    queryFn: () => listsFn({ data: undefined }),
    enabled: open,
  });
  const tournaments = useQuery({
    queryKey: ["source-tournaments", tournamentId],
    queryFn: () => tournamentsFn({ data: { exclude_id: tournamentId } }),
    enabled: open && source === "previous_tournament",
  });

  useEffect(() => {
    if (!open) return;
    setSource(initialSource);
    setSelected(new Set());
    setLoadedKey(null);
    const last = readLastEnrollmentSource();
    if (last && last.kind === initialSource) {
      if (last.kind === "club") setClubId(last.id);
      if (last.kind === "previous_tournament") setPrevTournamentId(last.id);
    }
  }, [open, initialSource]);

  const sourceReady =
    source === "all" ||
    (source === "club" && loadedKey === `list:${clubId}`) ||
    (source === "previous_tournament" && loadedKey === `tournament:${prevTournamentId}`);

  const load = () => {
    if (source === "club" && clubId) {
      setLoadedKey(`list:${clubId}`);
      writeLastEnrollmentSource({
        kind: "club",
        id: clubId,
        label: lists.data?.find((l) => l.id === clubId)?.name ?? null,
      });
    }
    if (source === "previous_tournament" && prevTournamentId) {
      setLoadedKey(`tournament:${prevTournamentId}`);
      writeLastEnrollmentSource({
        kind: "previous_tournament",
        id: prevTournamentId,
        label: tournaments.data?.find((t) => t.id === prevTournamentId)?.name ?? null,
      });
    }
    setSelected(new Set());
  };

  const plan = planEnrollment(Array.from(selected), enrolledIds);

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) setSelected(new Set());
      }}
      title="Enroll players"
      description="Pick an enrollment source, refine with filters, then enroll. Players already on the roster are never enrolled twice."
      className="flex max-h-[85vh] w-[min(900px,calc(100vw-2rem))] max-w-none flex-col"
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        <div className="space-y-4">
          <RadioGroup
            className="flex flex-wrap gap-4"
            value={source}
            onValueChange={(v) => {
              setSource(v as EnrollmentSourceKind);
              setSelected(new Set());
              setLoadedKey(null);
              writeLastEnrollmentSource({
                kind: v as EnrollmentSourceKind,
                id: null,
                label: null,
              });
            }}
          >
            <div className="flex items-center gap-2">
              <RadioGroupItem value="all" id="src-all" />
              <Label htmlFor="src-all">All players</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="club" id="src-list" />
              <Label htmlFor="src-list">Club</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="previous_tournament" id="src-prev" />
              <Label htmlFor="src-prev">Previous tournament</Label>
            </div>
          </RadioGroup>

          {source === "club" ? (
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-60 flex-1 space-y-1">
                <Label>Select club</Label>
                <Select value={clubId ?? ""} onValueChange={setClubId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose a list" />
                  </SelectTrigger>
                  <SelectContent>
                    {(lists.data ?? []).map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.name} ({l.player_count})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button type="button" variant="outline" disabled={!clubId} onClick={load}>
                Load players
              </Button>
            </div>
          ) : null}

          {source === "previous_tournament" ? (
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-60 flex-1 space-y-1">
                <Label>Select tournament</Label>
                <Select value={prevTournamentId ?? ""} onValueChange={setPrevTournamentId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose a tournament" />
                  </SelectTrigger>
                  <SelectContent>
                    {(tournaments.data ?? []).map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button type="button" variant="outline" disabled={!prevTournamentId} onClick={load}>
                Load players
              </Button>
            </div>
          ) : null}

          {sourceReady ? (
            <PlayerPicker
              key={loadedKey ?? "all"}
              tournamentId={tournamentId}
              sourceClubId={source === "club" ? clubId : null}
              sourceTournamentId={source === "previous_tournament" ? prevTournamentId : null}
              existingIds={enrolledIds}
              existingLabel="Enrolled"
              selected={selected}
              onSelectedChange={setSelected}
              autoSelectPage={source !== "all"}
              defaultEnrollmentMode={source === "all" ? "not_enrolled" : "all"}
            />
          ) : (
            <div className="rounded border border-dashed border-border p-6 text-center type-subheadline text-muted-foreground">
              Choose a source and press “Load players”.
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-col-reverse items-stretch gap-3 pt-1 pb-1 sm:flex-row sm:items-center sm:justify-between">
        <span className="type-caption-1 text-muted-foreground">
          {plan.toEnroll.length} to enroll
          {plan.alreadyEnrolled.length > 0
            ? ` · ${plan.alreadyEnrolled.length} already enrolled (skipped)`
            : ""}
        </span>
        <Button
          className="min-h-11 sm:min-h-9"
          disabled={plan.toEnroll.length === 0 || submitting}
          onClick={() => void onSubmit(plan.toEnroll)}
        >
          Enroll {plan.toEnroll.length > 0 ? `(${plan.toEnroll.length})` : ""}
        </Button>
      </div>
    </ResponsiveDialog>
  );
}
