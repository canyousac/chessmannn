// Tournament header — Registration Center design language: a breadcrumb trail
// ending in the phase pill, then a compact title row with the tournament facts
// on the left and the primary actions on the right. Presentation only.
// Archive / restore / delete live at the end of the Tournament details
// section, not here.

import { Link } from "@tanstack/react-router";
import { Link2, Link2Off } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CenterTitleRow } from "@/components/registration/center/CenterShell";
import { PublicVisibilityPill } from "@/components/common/PublicVisibilityPill";
import { TournamentStatusBadge } from "@/components/tournaments/TournamentStatusBadge";
import type { Tournament } from "@/services/tournament/tournaments.functions";
import { SharePublicPageButton } from "@/components/tournaments/SharePublicPageButton";
import type { ShareSlugEditor } from "@/components/registration/useEditShareSlug";
import { publicTournamentPath } from "@/lib/registration/public-link";
import { DetailInfoStrip } from "@/components/common/DetailInfoStrip";

interface Props {
  tournament: Tournament;
  playerCount: number;
  /** Parent event, when this tournament is grouped. NULL = standalone. */
  event?: {
    id: string;
    name: string;
    venue: string | null;
    city: string | null;
    start_date: string | null;
    end_date: string | null;
  } | null;
  onAttachToEvent?: () => void;
  onDetachFromEvent?: () => void;
  eventActionPending?: boolean;
  /**
   * FALSE hides every structural control (event attach/detach, share).
   * Arbiters keep the same header, read-only. Lifecycle actions live in the
   * Tournament details section, so they are not part of this header at all.
   */
  canManageStructure?: boolean;
  /** Persists the public-page flag. Omitted when the viewer cannot change it. */
  onSetPublic?: (isPublic: boolean) => Promise<unknown>;
  /** Organizer-only: rename the tournament link name from the Share card. */
  linkEdit?: ShareSlugEditor;
  publicPending?: boolean;
}

export function TournamentHeader({
  tournament,
  playerCount,
  event,
  onAttachToEvent,
  onDetachFromEvent,
  eventActionPending,
  canManageStructure = true,
  onSetPublic,
  linkEdit,
  publicPending,
}: Props) {
  // Section-level values win; NULL falls back to the event's value.
  const venue = tournament.venue ?? event?.venue ?? null;
  const venueInherited = !tournament.venue && Boolean(event?.venue);
  const rawDate = tournament.start_date ?? event?.start_date ?? null;
  const rawEndDate = tournament.end_date ?? event?.end_date ?? rawDate;
  const dateInherited = !tournament.start_date && Boolean(event?.start_date);
  return (
    <div className="space-y-3">
      <CenterTitleRow
        title={tournament.name}
        titleExtra={
          <span className="inline-flex flex-wrap items-center gap-2">
            <TournamentStatusBadge tournament={tournament} />
            <PublicVisibilityPill
              isPublic={tournament.is_public}
              pending={publicPending}
              {...(onSetPublic
                ? {
                    onToggle: (next: boolean) => {
                      void onSetPublic(next).catch(() => undefined);
                    },
                  }
                : {})}
            />
          </span>
        }

        actions={
          <>
            {/* Secondary actions are visible at md+; below that the share
                control appears in the same row. */}
            <div className="hidden flex-wrap items-center gap-2 md:flex">
              {canManageStructure ? (
                event ? (
                  <Button
                    variant="outline"
                    className="h-8 gap-1.5 px-2.5 type-caption-1"
                    disabled={eventActionPending}
                    onClick={onDetachFromEvent}
                  >
                    <Link2Off className="size-3.5" aria-hidden="true" />
                    Detach from event
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    className="h-8 gap-1.5 px-2.5 type-caption-1"
                    disabled={eventActionPending}
                    onClick={onAttachToEvent}
                  >
                    <Link2 className="size-3.5" aria-hidden="true" />
                    Attach to event
                  </Button>
                )
              ) : null}
              {onSetPublic ? (
                <SharePublicPageButton
                  publicPath={publicTournamentPath(tournament.slug)}
                  entity="tournament"
                  isPublic={tournament.is_public}
                  onChange={onSetPublic}
                  pending={publicPending}
                  linkEdit={linkEdit}
                />
              ) : null}
            </div>

            <div className="flex items-center gap-2 md:hidden">
              {onSetPublic ? (
                <SharePublicPageButton
                  publicPath={publicTournamentPath(tournament.slug)}
                  entity="tournament"
                  isPublic={tournament.is_public}
                  onChange={onSetPublic}
                  pending={publicPending}
                  linkEdit={linkEdit}
                />
              ) : null}
            </div>
          </>
        }
      />
      <DetailInfoStrip
        startDate={rawDate}
        endDate={rawEndDate}
        venue={venue}
        location={event?.city ?? null}
        venueInherited={venueInherited}
        dateInherited={dateInherited}
        playerCount={playerCount}
        currentRound={tournament.current_round}
        totalRounds={tournament.num_rounds}
      />
    </div>
  );
}
