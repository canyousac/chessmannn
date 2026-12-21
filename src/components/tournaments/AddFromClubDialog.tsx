import { ClubAvatar } from "@/components/clubs/ClubAvatar";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FilterSearchInput } from "@/components/common/filter-toolbar";
import { Badge } from "@/components/ui/badge";
import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { PanelError } from "@/components/common/PanelStates";
import { listClubs } from "@/services/club/clubGroups.functions";
import { listClubEnrollmentCandidates } from "@/services/club/enrollmentSources.functions";
import {
  filterClubCandidates,
  selectAllCandidates,
  selectableCandidates,
  type ClubCandidate,
} from "@/services/club/club-enrollment";
import { planEnrollment, toggleSelection } from "@/services/club/enrollment-sources";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Player ids already on this tournament's roster. */
  enrolledIds: ReadonlySet<string>;
  /** Registration numbers by player id, so search matches the players table. */
  registrationNumbers?: ReadonlyMap<string, string | null>;
  submitting?: boolean;
  onConfirm: (playerIds: string[]) => void;
}

/**
 * Clubs are a read-only source of players here: selecting members and enrolling
 * them never changes club membership or player profiles, and creates no lasting
 * tournament↔club relationship.
 */
export function AddFromClubDialog({
  open,
  onOpenChange,
  enrolledIds,
  registrationNumbers = new Map(),
  submitting,
  onConfirm,
}: Props) {
  const clubsFn = useServerFn(listClubs);
  const membersFn = useServerFn(listClubEnrollmentCandidates);

  const [clubId, setClubId] = useState<string | null>(null);
  const [term, setTerm] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (open) return;
    setClubId(null);
    setTerm("");
    setSelected(new Set());
  }, [open]);

  const clubsQuery = useQuery({
    queryKey: ["clubs"],
    queryFn: () => clubsFn({ data: undefined }),
    enabled: open,
  });

  const membersQuery = useQuery({
    queryKey: ["club-enrollment-candidates", clubId],
    queryFn: () => membersFn({ data: { club_id: clubId! } }),
    enabled: open && !!clubId,
  });

  const club = clubsQuery.data?.find((c) => c.id === clubId) ?? null;
  const members: ClubCandidate[] = useMemo(() => membersQuery.data ?? [], [membersQuery.data]);
  const visible = useMemo(
    () => filterClubCandidates(members, term, registrationNumbers),
    [members, term, registrationNumbers],
  );
  const selectable = useMemo(
    () => selectableCandidates(visible, enrolledIds),
    [visible, enrolledIds],
  );
  const plan = planEnrollment(Array.from(selected), enrolledIds);

  const backToClubs = () => {
    setClubId(null);
    setTerm("");
    setSelected(new Set());
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add players from club"
      description={
        club
          ? "Pick the players to enroll. Club membership is not changed."
          : "Reuse a club as a group of players for this tournament."
      }
      className="w-[min(38rem,calc(100vw-2rem))]"
    >
      <div className="space-y-3">
        {!clubId ? (
          clubsQuery.isLoading ? (
            <p className="type-footnote text-text-secondary">Loading clubs…</p>
          ) : clubsQuery.error ? (
            <PanelError message="Couldn't load your clubs. Please try again." />
          ) : (clubsQuery.data ?? []).length === 0 ? (
            <div className="rounded-xl border border-border p-6 text-center">
              <Users className="mx-auto size-6 text-text-secondary" aria-hidden />
              <p className="mt-2 font-medium">No clubs yet</p>
              <p className="type-footnote mt-1 text-text-secondary">
                Create a Club to reuse groups of players across tournaments.
              </p>
              <Button variant="outline" size="sm" className="mt-3" asChild>
                <Link to="/clubs" onClick={() => onOpenChange(false)}>
                  Go to Clubs
                </Link>
              </Button>
            </div>
          ) : (
            <ul className="max-h-[55dvh] divide-y divide-border overflow-y-auto rounded-xl border border-border">
              {(clubsQuery.data ?? []).map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-muted/50"
                    onClick={() => setClubId(c.id)}
                  >
                    <ClubAvatar clubId={c.id} name={c.name} size={32} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{c.name}</span>
                      <span className="type-footnote block text-text-secondary">
                        {c.player_count} player{c.player_count === 1 ? "" : "s"}
                      </span>
                    </span>
                    <ChevronLeft className="size-4 rotate-180 text-text-secondary" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                className="type-footnote inline-flex items-center text-text-accent"
                onClick={backToClubs}
              >
                <ChevronLeft className="size-4" aria-hidden />
                Clubs
              </button>
              <span className="type-footnote min-w-0 truncate text-text-secondary">
                {club?.name} · {members.length} player{members.length === 1 ? "" : "s"}
              </span>
            </div>

            <FilterSearchInput
              id="club-candidates-search"
              value={term}
              onChange={setTerm}
              placeholder="Search players"
            />

            {membersQuery.isLoading ? (
              <p className="type-footnote text-text-secondary">Loading players…</p>
            ) : membersQuery.error ? (
              <PanelError message="Couldn't load the players in this club." />
            ) : members.length === 0 ? (
              <p className="type-footnote py-6 text-center text-text-secondary">
                No players in this club yet.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={selectable.length === 0}
                      onClick={() => setSelected(selectAllCandidates(selected, selectable))}
                    >
                      Select all visible
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={selected.size === 0}
                      onClick={() => setSelected(new Set())}
                    >
                      Clear selection
                    </Button>
                  </div>
                  <span className="type-footnote text-text-secondary">
                    {plan.toEnroll.length} selected
                  </span>
                </div>

                <ul className="max-h-[45dvh] divide-y divide-border overflow-y-auto rounded-xl border border-border">
                  {visible.map((p) => {
                    const already = enrolledIds.has(p.id);
                    return (
                      <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
                        <Checkbox
                          checked={already || selected.has(p.id)}
                          disabled={already}
                          aria-label={p.name}
                          onCheckedChange={() => setSelected(toggleSelection(selected, p.id))}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{p.name}</span>
                          <span className="type-footnote block text-text-secondary">
                            Rating {p.rating}
                            {p.federation ? ` · ${p.federation}` : ""}
                          </span>
                        </span>
                        {already ? (
                          <Badge variant="secondary" className="shrink-0">
                            Already added
                          </Badge>
                        ) : null}
                      </li>
                    );
                  })}
                  {visible.length === 0 ? (
                    <li className="type-footnote px-4 py-6 text-center text-text-secondary">
                      No players match that search.
                    </li>
                  ) : null}
                </ul>
              </>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                loading={submitting}
                disabled={plan.toEnroll.length === 0}
                onClick={() => onConfirm(plan.toEnroll)}
              >
                Add players ({plan.toEnroll.length})
              </Button>
            </div>
          </>
        )}
      </div>
    </ResponsiveDialog>
  );
}
