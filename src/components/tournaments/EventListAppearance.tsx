import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Image, MoreVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CornerArtPicker } from "@/components/events/CornerArtPicker";
import { ThemeSwatches } from "@/components/events/EventTournamentsPanel";
import {
  useCornerArtSrc,
  useTournamentCardThemes,
} from "@/components/events/tournament-card-theme";
import { artworkColor, CARD_THEME_PALETTE, stableHash } from "@/lib/events/card-themes";
import { pillInk } from "@/lib/events/corner-art";

/** Event-only preferences never share keys with tournament appearance. */
export function useEventListAppearance(id: string) {
  const appearance = useTournamentCardThemes(
    [{ id, color: CARD_THEME_PALETTE[stableHash(id) % CARD_THEME_PALETTE.length] }],
    "tp-event",
  );
  const theme = appearance.themes[0];
  const artColor = artworkColor(theme, appearance.artColors[id]);
  const src = useCornerArtSrc(theme.art, artColor);
  return { ...appearance, theme, artColor, src };
}

/** Appearance for a standalone tournament card. It reads the tournament key
 * space ("tp"), so its device-local theme, artwork and colour choices match
 * the ones already shown on the tournament detail page and the event panel. */
export function useTournamentListAppearance(id: string) {
  const appearance = useTournamentCardThemes([{ id }]);
  const theme = appearance.themes[0];
  const artColor = artworkColor(theme, appearance.artColors[id]);
  const src = useCornerArtSrc(theme.art, artColor);
  return { ...appearance, theme, artColor, src };
}

export type TournamentListAppearance = ReturnType<typeof useTournamentListAppearance>;

export function EventListArtwork({
  appearance,
  height = 66,
}: {
  appearance: ReturnType<typeof useEventListAppearance>;
  /** Artwork height in px; standalone tournament cards sit lower at 56. */
  height?: number;
}) {
  const { theme, src } = appearance;
  const width = Math.round((theme.art.width * height) / theme.art.height);
  return (
    <span className="tp-eart" aria-hidden="true">
      {src ? <img src={src} width={width} height={height} alt="" /> : null}
    </span>
  );
}

export function eventListStyle(
  appearance: ReturnType<typeof useEventListAppearance>,
): CSSProperties {
  return cardStyle(appearance);
}

/** Card colour tokens shared by the event and standalone tournament cards. */
export function cardStyle(appearance: Pick<TournamentListAppearance, "theme">): CSSProperties {
  return {
    "--c": appearance.theme.color,
    "--pill-ink": pillInk(appearance.theme.color),
  } as CSSProperties;
}

export function EventAppearanceMenu({
  id,
  name,
  appearance,
  children,
}: {
  id: string;
  name: string;
  appearance: ReturnType<typeof useEventListAppearance>;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [picker, setPicker] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div className="tp-menu" ref={ref}>
      <Button
        variant="ghost"
        className="tp-eb"
        aria-label={`Event options for ${name}`}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
      >
        <MoreVertical aria-hidden="true" />
      </Button>
      {open ? (
        <div className="tp-pop" role="menu">
          <ThemeSwatches
            current={appearance.theme.color}
            original={appearance.theme.defaultColor}
            onPick={(color) =>
              appearance.changeColor(id, color === appearance.theme.defaultColor ? null : color)
            }
          />
          <ThemeSwatches
            label="Artwork color"
            current={appearance.artColor}
            original={appearance.theme.art.base}
            onPick={(color) => appearance.setArtColor(id, color)}
          />
          <Button
            variant="ghost"
            data-art-control=""
            className="tp-item"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setPicker(true);
            }}
          >
            <Image aria-hidden="true" />
            Corner artwork
          </Button>
          {children ? (
            <>
              <div className="tp-sep" />
              {children}
            </>
          ) : null}
        </div>
      ) : null}
      {picker ? (
        <CornerArtPicker
          open={picker}
          onOpenChange={setPicker}
          selected={appearance.theme.art.id}
          onPick={(art) => appearance.setArt(id, art)}
        />
      ) : null}
    </div>
  );
}
