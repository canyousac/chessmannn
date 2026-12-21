// Tournament header — the tournament's own hero card: the status pill and the
// public/offline pill, the tournament facts and the primary actions. There is
// no breadcrumb trail above the card. Presentation only.
// Archive / restore / delete live at the end of the Tournament details
// section, not here.

import { type CSSProperties } from "react";
import { Link2, Link2Off } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PublicVisibilityPill } from "@/components/common/PublicVisibilityPill";
import { getTournamentDisplayBadge } from "@/lib/tournaments/display-status";
import { artworkColor, type CardThemeInput } from "@/lib/events/card-themes";
import { pillInk } from "@/lib/events/corner-art";
import {
  useTournamentCardThemes,
  useCornerArtSrc,
} from "@/components/events/tournament-card-theme";
import type { Tournament } from "@/services/tournament/tournaments.functions";
import { SharePublicPageButton } from "./SharePublicPageButton";
import type { ShareSlugEditor } from "@/components/registration/useEditShareSlug";
import { publicTournamentPath } from "@/lib/registration/public-link";
import { DetailInfoStrip } from "@/components/common/DetailInfoStrip";

interface Props {
  tournament: Tournament;
  playerCount: number;
  appearanceCards?: readonly CardThemeInput[];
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
  appearanceCards,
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
  const cards = appearanceCards?.some((card) => card.id === tournament.id)
    ? appearanceCards
    : [{ id: tournament.id }];
  const { themes, artColors } = useTournamentCardThemes(cards);
  const theme = themes[cards.findIndex((card) => card.id === tournament.id)];
  const artSrc = useCornerArtSrc(theme.art, artworkColor(theme, artColors[tournament.id]));
  const badge = getTournamentDisplayBadge(tournament);
  const played = Math.min(tournament.num_rounds, Math.max(0, tournament.current_round));
  const caption =
    played >= tournament.num_rounds && tournament.num_rounds > 0
      ? `All ${tournament.num_rounds} rounds played`
      : played > 0
        ? `Round ${played} of ${tournament.num_rounds}`
        : "Not started";
  const style = { "--c": theme.color, "--pill-ink": pillInk(theme.color) } as CSSProperties;
  return (
    <div className="tp tp-detail" style={style}>
      <section className="tp-dhero" aria-label="Tournament overview">
        <div className="tp-hart" aria-hidden="true">
          {artSrc ? <img src={artSrc} alt="" data-art-id={theme.art.id} /> : null}
        </div>
        <div className="tp-hr1">
          <span className="tp-hpills">
            <span
              className={
                ["closed", "archived", "offline"].includes(badge.status)
                  ? "tp-pill tp-pill-soft"
                  : "tp-pill"
              }
              data-tournament-status={badge.status}
            >
              {badge.label}
            </span>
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
          <div className="tp-acts">
            {canManageStructure && (event ? onDetachFromEvent : onAttachToEvent) ? (
              <Button
                variant="ghost"
                className="tp-wh"
                disabled={eventActionPending}
                onClick={event ? onDetachFromEvent : onAttachToEvent}
              >
                {event ? <Link2Off aria-hidden="true" /> : <Link2 aria-hidden="true" />}
                {event ? "Detach from event" : "Attach to event"}
              </Button>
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
        </div>
        <h1 className="tp-ht">{tournament.name}</h1>
        <p className="tp-hs">{caption}</p>
      </section>
      <DetailInfoStrip
        className="tp-detail-strip"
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
