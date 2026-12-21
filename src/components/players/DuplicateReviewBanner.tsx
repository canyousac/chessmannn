// Possible-duplicate warning banner + review dialog for the Players page.
//
// Groups are derived client-side from the already-fetched roster
// (see src/lib/players/duplicates.ts). Editing reuses the existing dialog.

import { AlertTriangle } from "lucide-react";
import { useState } from "react";

import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { DuplicateGroup } from "@/lib/players/duplicates";

export interface DuplicateReviewBannerProps {
  groups: readonly DuplicateGroup[];
  playerCount: number;
  /** Opens the existing edit-player dialog for the given player id. */
  onEditPlayer: (playerId: string) => void;
  /**
   * Optional: the existing CTA also activates the caller's existing
   * `duplicatesOnly` roster filter, so the roster behind the dialog is already
   * narrowed to the flagged records. No new filter is introduced.
   */
  onReview?: () => void;
}

export function DuplicateReviewBanner({
  groups,
  playerCount,
  onEditPlayer,
  onReview,
}: DuplicateReviewBannerProps) {
  const [open, setOpen] = useState(false);
  if (groups.length === 0) return null;

  return (
    <>
      <div className="border-warning/40 bg-warning/10 flex flex-col gap-3 rounded-xl border p-3 sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4 sm:p-4">
        <div className="flex min-w-0 items-start gap-3">
          <AlertTriangle className="text-warning mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 space-y-0.5">
            <p className="type-subheadline font-medium">
              {playerCount} possible duplicate player{playerCount === 1 ? "" : "s"} found
            </p>
            <p className="text-muted-foreground type-caption-1">
              Similar names, phone numbers or email addresses detected across {groups.length} group
              {groups.length === 1 ? "" : "s"}.
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="w-full sm:w-auto"
          onClick={() => {
            onReview?.();
            setOpen(true);
          }}
        >
          Review duplicates
        </Button>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Possible duplicate players</DialogTitle>
            <DialogDescription>
              Review each group and correct or archive the extra records. Nothing is changed
              automatically.
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-4">
            {groups.map((group) => (
              <li key={group.key} className="border-border rounded-lg border p-3">
                <p className="text-muted-foreground type-caption-1">{group.reason}</p>
                <ul className="mt-2 space-y-2">
                  {group.members.map((member) => (
                    <li key={member.id} className="flex items-center gap-3">
                      <PlayerAvatar name={member.name} playerId={member.id} className="size-7" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate type-subheadline font-medium">{member.name}</p>
                        <p className="text-muted-foreground type-caption-1">
                          Rating {member.rating > 0 ? member.rating : "—"}
                          {member.phone ? ` · ${member.phone}` : ""}
                          {member.email ? ` · ${member.email}` : ""}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setOpen(false);
                          onEditPlayer(member.id);
                        }}
                      >
                        Edit
                      </Button>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
