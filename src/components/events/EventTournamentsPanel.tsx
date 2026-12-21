/**
 * Event "Tournaments" tab — card grid presentation of the event's sections.
 *
 * Presentation only: attach / detach / create mutations and permissions stay
 * in the event route, which passes them in as callbacks. Styles are scoped
 * under `.tp` in src/styles/event-tournaments.css.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { Calendar, MapPin, type Icon } from "@phosphor-icons/react";
import { Image } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CornerArtPicker } from "./CornerArtPicker";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cornerArtSize, pillInk } from "@/lib/events/corner-art";
import { artworkColor, CARD_THEME_PALETTE, type CardTheme } from "@/lib/events/card-themes";
import { getTournamentDisplayBadge } from "@/lib/tournaments/display-status";
import { formatEventDates, resolveSectionInfo } from "@/services/events/event-helpers";
import type { EventRecord, EventSection } from "@/services/events/events.types";
import { useTournamentCardThemes, useCornerArtSrc } from "./tournament-card-theme";

/** A card's tournament; `art` (file name without .svg) and `color` are optional overrides. */
export type TournamentCardSection = EventSection & {
  art?: string | null;
  color?: string | null;
};

/** Statuses shown as a soft tinted pill; everything else is "open" (solid fill). */
const TINTED_STATUSES = new Set(["closed", "archived", "offline"]);

const Svg = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="tp-ic">
    {children}
  </svg>
);
const Dots = () => (
  <Svg>
    <circle cx="12" cy="5.5" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="12" cy="18.5" r="1.4" fill="currentColor" stroke="none" />
  </Svg>
);
const UnlinkIcon = () => (
  <Svg>
    <path d="M10 14a3.5 3.5 0 0 0 5 0l4-4a3.5 3.5 0 0 0-5-5l-.5.5M14 10a3.5 3.5 0 0 0-5 0l-4 4a3.5 3.5 0 0 0 5 5l.5-.5M16 21v-2M19 16h2M3 8h2M8 3v2" />
  </Svg>
);
const Plus = () => (
  <Svg>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);
const Chevron = () => (
  <Svg>
    <path d="M6 9l6 6 6-6" />
  </Svg>
);

/**
 * Venue / date glyphs use the same Phosphor duotone weight as the workspace
 * sidebar so the card footer reads as part of the same icon family.
 */
const MetaIcon = ({ icon: Icon }: { icon: Icon }) => (
  <Icon weight="duotone" className="tp-meta-ic" aria-hidden="true" />
);
const Pin = () => <MetaIcon icon={MapPin} />;
const EventCalendar = () => <MetaIcon icon={Calendar} />;

type EventInfo = Pick<EventRecord, "venue" | "start_date" | "end_date">;

const THEME_PRESETS = CARD_THEME_PALETTE;

/** "Theme color" swatches: presets, a custom colour, and the artwork's original colour. */
export function ThemeSwatches({
  current,
  original,
  onPick,
  label = "Theme color",
}: {
  current: string;
  original: string;
  onPick: (color: string) => void;
  label?: string;
}) {
  const cur = current.toLowerCase();
  return (
    <>
      <div className="tp-sw-l">{label}</div>
      <div className="tp-sws">
        {THEME_PRESETS.map((c) => (
          <Button
            variant="ghost"
            key={c}
            type="button"
            className="tp-sw"
            style={{ "--sw": c } as CSSProperties}
            aria-label={`${label} ${c}`}
            aria-pressed={c === cur}
            onClick={() => onPick(c)}
          />
        ))}
        <label className="tp-sw tp-swc" title="Custom color">
          <input
            type="color"
            value={cur}
            aria-label={label === "Theme color" ? "Custom color" : "Custom artwork color"}
            onChange={(e) => onPick(e.target.value)}
          />
        </label>
        <Button
          variant="ghost"
          type="button"
          className="tp-sw"
          style={{ "--sw": original } as CSSProperties}
          title={label === "Theme color" ? "Original color" : "Original artwork color"}
          aria-label={label === "Theme color" ? "Original color" : "Original artwork color"}
          aria-pressed={original === cur}
          onClick={() => onPick(original)}
        >
          <span style={{ color: pillInk(original) }} aria-hidden="true">
            ↺
          </span>
        </Button>
      </div>
      <div className="tp-sep" />
    </>
  );
}

/** Click-toggled card menu (not Radix) so a touch tap can't open-and-dismiss in one gesture. */
function CardMenu({
  name,
  onDetach,
  color,
  originalColor,
  onColor,
  onArtwork,
  artColor,
  originalArtColor,
  onArtColor,
}: {
  name: string;
  onDetach: () => void;
  color: string;
  originalColor: string;
  onColor: (color: string) => void;
  onArtwork: () => void;
  artColor: string;
  originalArtColor: string;
  onArtColor: (color: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div className="tp-menu" ref={ref}>
      <Button
        variant="ghost"
        type="button"
        className="tp-more"
        aria-label={`More actions for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Dots />
      </Button>
      {open ? (
        <div className="tp-pop" role="menu">
          <ThemeSwatches current={color} original={originalColor} onPick={onColor} />
          <ThemeSwatches
            label="Artwork color"
            current={artColor}
            original={originalArtColor}
            onPick={onArtColor}
          />
          <Button
            variant="ghost"
            data-art-control=""
            role="menuitem"
            className="tp-item"
            onClick={() => {
              setOpen(false);
              onArtwork();
            }}
          >
            <Image aria-hidden="true" /> Corner artwork
          </Button>
          <Button
            variant="ghost"
            type="button"
            role="menuitem"
            className="tp-item tp-danger"
            onClick={() => {
              setOpen(false);
              onDetach();
            }}
          >
            <UnlinkIcon /> Detach from event
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function roundsCaption(section: EventSection, played: number, closed: boolean): string {
  const total = section.num_rounds;
  if (closed && played >= total) return `All ${total} rounds played`;
  if (played <= 0) return "Not started";
  if (played >= total) return `All ${total} rounds played`;
  return `Round ${played} of ${total}`;
}

function TournamentCard({
  section,
  event,
  canManage,
  theme,
  onColor,
  onArt,
  artColorOverride,
  onArtColor,
  onOpen,
  onDetach,
}: {
  section: TournamentCardSection;
  event: EventInfo | null | undefined;
  canManage: boolean;
  theme: CardTheme;
  onColor: (id: string, color: string | null) => void;
  onArt: (id: string, art: string | null) => void;
  artColorOverride?: string;
  onArtColor: (id: string, color: string | null) => void;
  onOpen: (section: EventSection) => void;
  onDetach: (section: EventSection) => void;
}) {
  const [artPickerOpen, setArtPickerOpen] = useState(false);
  const badge = getTournamentDisplayBadge(section);
  const closed = badge.status === "closed";
  const total = Math.max(0, section.num_rounds ?? 0);
  const played = Math.min(total, closed ? total : Math.max(0, section.current_round ?? 0));
  const info = resolveSectionInfo(event, section);
  const { art, color, defaultColor } = theme;
  const size = cornerArtSize(art.width, art.height, art.collection);
  const colorHex = color;
  const currentArtColor = artworkColor(theme, artColorOverride);
  const artSrc = useCornerArtSrc(art, currentArtColor);
  const tinted = TINTED_STATUSES.has(badge.status);
  const style = { "--c": color, "--pill-ink": pillInk(color) } as CSSProperties;

  const pickColor = (next: string) => {
    const hex = next.toLowerCase();
    if (hex === color.toLowerCase()) return;
    onColor(section.id, hex === defaultColor ? null : hex);
  };

  // Design and artwork colour choices never write the theme colour.
  const pickArt = (id: string | null) => {
    onArt(section.id, id);
  };

  return (
    <article className="tp-card" style={style}>
      <span className="tp-art" aria-hidden="true">
        {artSrc ? (
          <img
            src={artSrc}
            width={size.width}
            height={size.height}
            data-collection={art.collection}
            alt=""
          />
        ) : null}
      </span>
      <div className="tp-r1">
        <span
          className={tinted ? "tp-pill tp-pill-soft" : "tp-pill"}
          data-tournament-status={badge.status}
        >
          {badge.label}
        </span>
        {canManage ? (
          <CardMenu
            name={section.name}
            onDetach={() => onDetach(section)}
            color={colorHex}
            originalColor={defaultColor}
            onColor={pickColor}
            onArtwork={() => setArtPickerOpen(true)}
            artColor={currentArtColor}
            originalArtColor={art.base}
            onArtColor={(next) => onArtColor(section.id, next.toLowerCase())}
          />
        ) : null}
      </div>

      <div className="tp-ttl">
        <h2 className="tp-nm">
          <Button variant="ghost" type="button" className="tp-open" onClick={() => onOpen(section)}>
            {section.name}
          </Button>
        </h2>
        <p className="tp-sd">{roundsCaption(section, played, closed)}</p>
      </div>

      <div className="tp-hero">
        <div className="tp-pl">
          <b>{section.player_count}</b>
          <span>Players</span>
        </div>
        <div className="tp-rd">
          <b>{total}</b>
          <span>Rounds</span>
        </div>
      </div>

      {total > 0 ? (
        <div className="tp-bl" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => (
            <i key={i} className={i < played ? "" : "off"} />
          ))}
        </div>
      ) : null}

      <div className="tp-ft">
        <div className="tp-meta">
          <Pin />
          <span>{info.venue ?? "Venue TBC"}</span>
        </div>
        <div className="tp-meta">
          <EventCalendar />
          <span>{formatEventDates(info.start_date, info.end_date)}</span>
        </div>
      </div>
      {canManage && artPickerOpen ? (
        <CornerArtPicker
          open={artPickerOpen}
          onOpenChange={setArtPickerOpen}
          selected={art.id}
          onPick={pickArt}
        />
      ) : null}
    </article>
  );
}

export interface EventTournamentsPanelProps {
  event: EventInfo | null | undefined;
  sections: TournamentCardSection[];
  loading: boolean;
  canManage: boolean;
  attachable: { id: string; name: string }[];
  attachPending: boolean;
  onOpen: (section: EventSection) => void;
  onNew: () => void;
  onAttach: (tournamentId: string) => void;
  onDetach: (section: EventSection) => void;
}

export function EventTournamentsPanel({
  event,
  sections,
  loading,
  canManage,
  attachable,
  attachPending,
  onOpen,
  onNew,
  onAttach,
  onDetach,
}: EventTournamentsPanelProps) {
  const { themes, artColors, changeColor, setArt, setArtColor } = useTournamentCardThemes(sections);
  return (
    <section className="tp">
      <header className="tp-hd">
        <div className="tp-t">
          <p className="tp-sub">Manage and track your tournaments</p>
          <h2>Tournaments</h2>
        </div>
        {canManage ? (
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  type="button"
                  className="tp-wh"
                  disabled={attachPending || attachable.length === 0}
                  title={
                    attachable.length === 0 ? "No standalone tournaments to attach" : undefined
                  }
                >
                  Attach existing <Chevron />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-72 min-w-56 overflow-y-auto">
                {attachable.map((t) => (
                  <DropdownMenuItem key={t.id} onSelect={() => onAttach(t.id)}>
                    {t.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button type="button" className="tp-bu" onClick={onNew}>
              <Plus /> New tournament
            </Button>
          </>
        ) : null}
      </header>

      {loading ? (
        <div className="tp-grid" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="tp-card tp-skel" />
          ))}
        </div>
      ) : sections.length === 0 ? (
        <p className="tp-empty">No tournaments yet.</p>
      ) : (
        <div className="tp-grid">
          {sections.map((s, i) => (
            <TournamentCard
              key={s.id}
              section={s}
              event={event}
              canManage={canManage}
              theme={themes[i]}
              onColor={changeColor}
              onArt={setArt}
              artColorOverride={artColors[s.id]}
              onArtColor={setArtColor}
              onOpen={onOpen}
              onDetach={onDetach}
            />
          ))}
        </div>
      )}
    </section>
  );
}
