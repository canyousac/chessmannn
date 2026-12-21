import type { CSSProperties, ReactNode } from "react";
import { useEventListAppearance } from "@/components/tournaments/EventListAppearance";
import { EVENT_STATUS_LABELS } from "@/components/tournaments/TournamentsBrowser";
import { pillInk } from "@/lib/events/corner-art";

/** Event page hero matching the tournament detail hero: the event card's own
 * device-local colour and corner artwork, status pill, public-visibility pill,
 * title and caption. Presentation only — actions are passed in by the route. */
export function EventHero({
  id,
  name,
  status,
  tournamentCount,
  visibility,
  actions,
}: {
  id: string;
  name: string;
  status: string;
  tournamentCount: number;
  /** Public/offline pill shown right after the status pill inside the hero. */
  visibility?: ReactNode;
  actions?: ReactNode;
}) {
  const appearance = useEventListAppearance(id);
  const { theme, src } = appearance;
  const style = { "--c": theme.color, "--pill-ink": pillInk(theme.color) } as CSSProperties;
  const soft = ["completed", "archived", "draft", "closed"].includes(status);
  return (
    <div className="tp tp-detail" style={style}>
      <section className="tp-dhero" aria-label="Event overview">
        <div className="tp-hart" aria-hidden="true">
          {src ? <img src={src} alt="" data-art-id={theme.art.id} /> : null}
        </div>
        <div className="tp-hr1">
          <span className="tp-hpills">
            <span className={soft ? "tp-pill tp-pill-soft" : "tp-pill"}>
              {EVENT_STATUS_LABELS[status] ?? status}
            </span>
            {visibility}
          </span>
          {actions ? <div className="tp-acts">{actions}</div> : null}
        </div>
        <h1 className="tp-ht">{name}</h1>
        <p className="tp-hs">
          Event · {tournamentCount} {tournamentCount === 1 ? "tournament" : "tournaments"}
        </p>
      </section>
    </div>
  );
}
