// "More" (⋯) menu for a bulk selection of players: add them to an existing
// club, create a new club containing them, or write the selection to a CSV
// file. Reuses the existing club server functions (createClub +
// addPlayersToList) so authorization stays in one place, and the export handler
// comes from the panel that owns the rows so each list exports its own columns.

import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, MoreHorizontal, Plus, UserCheck, Users } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ClubFormDialog } from "@/components/clubs/ClubFormDialog";
import { toastError } from "@/lib/errors/toast";
import { addPlayersToList, createClub, listClubs } from "@/services/club/clubGroups.functions";
import type { ClubInput } from "@/services/club/clubs.schema";

interface Props {
  /** Saved player ids only; registration-only entries cannot join a club. */
  playerIds: string[];
  onDone?: () => void;
  /** Writes the current selection to a file; the item is inert without it. */
  onExport?: () => void;
  /** Opens bulk check-in for the eligible selection; item hidden without it. */
  onCheckIn?: () => void;
  renderActions?: (actions: {
    onAddToClub: () => void;
    onCreateClub: () => void;
    disabled: boolean;
  }) => ReactNode;
}

export function SelectedPlayersClubMenu({
  playerIds,
  onDone,
  onExport,
  onCheckIn,
  renderActions,
}: Props) {
  const qc = useQueryClient();
  const listFn = useServerFn(listClubs);
  const createFn = useServerFn(createClub);
  const addFn = useServerFn(addPlayersToList);
  const [addOpen, setAddOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [clubId, setClubId] = useState("");

  const clubsQuery = useQuery({
    queryKey: ["clubs", "picker"],
    queryFn: () => listFn({ data: {} }),
    enabled: addOpen,
  });

  const finish = (message: string) => {
    qc.invalidateQueries({ queryKey: ["clubs"] });
    toast.success(message);
    setAddOpen(false);
    setCreateOpen(false);
    setClubId("");
    onDone?.();
  };

  const addMut = useMutation({
    mutationFn: () => addFn({ data: { club_id: clubId, player_ids: playerIds } }),
    onSuccess: (r) => {
      const club = clubsQuery.data?.find((c) => c.id === clubId)?.name ?? "the club";
      finish(r.added === 0 ? `Already in ${club}` : `Added ${r.added} player(s) to ${club}`);
    },
    onError: (e) => toastError(e, "We couldn't add these players to the club."),
  });

  const createMut = useMutation({
    mutationFn: async (values: ClubInput) => {
      const club = await createFn({ data: values });
      await addFn({ data: { club_id: club.id, player_ids: playerIds } });
      return club;
    },
    onSuccess: (club) => finish(`Created ${club.name} with ${playerIds.length} player(s)`),
    onError: (e) => toastError(e, "We couldn't create the club."),
  });

  const disabled = playerIds.length === 0;

  return (
    <>
      {renderActions ? (
        renderActions({
          onAddToClub: () => setAddOpen(true),
          onCreateClub: () => setCreateOpen(true),
          disabled,
        })
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="min-h-11 min-w-11" aria-label="More">
              <MoreHorizontal className="size-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {onCheckIn ? (
              <>
                <DropdownMenuItem onSelect={() => onCheckIn()}>
                  <UserCheck className="mr-2 size-4" />
                  Mark checked in
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            ) : null}
            <DropdownMenuItem disabled={disabled} onSelect={() => setAddOpen(true)}>
              <Users className="mr-2 size-4" />
              Add to club
            </DropdownMenuItem>
            <DropdownMenuItem disabled={disabled} onSelect={() => setCreateOpen(true)}>
              <Plus className="mr-2 size-4" />
              Create club with selected
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={!onExport} onSelect={() => onExport?.()}>
              <Download className="mr-2 size-4" />
              Export players
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add {playerIds.length} player(s) to a club</DialogTitle>
          </DialogHeader>
          <DialogBody>
            {clubsQuery.data && clubsQuery.data.length === 0 ? (
              <p className="type-footnote text-text-secondary">
                No clubs yet. Use “Create club with selected” instead.
              </p>
            ) : (
              <Select value={clubId} onValueChange={setClubId}>
                <SelectTrigger className="min-h-11" aria-label="Choose club">
                  <SelectValue placeholder={clubsQuery.isLoading ? "Loading…" : "Choose club"} />
                </SelectTrigger>
                <SelectContent>
                  {(clubsQuery.data ?? []).map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name} ({c.player_count})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button disabled={!clubId || addMut.isPending} onClick={() => addMut.mutate()}>
              Add to club
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ClubFormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        submitting={createMut.isPending}
        onSubmit={(values) => createMut.mutate(values)}
      />
    </>
  );
}
