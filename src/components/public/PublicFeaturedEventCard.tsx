import { useState } from "react";
import { ArrowRight, CalendarDays, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DEFAULT_EVENT_BANNER } from "@/lib/events/default-banner";
import type { FeaturedEvent } from "@/lib/events/featured-events";
import "@/styles/public-featured-events.css";

type FeaturedCardState = {
  key: "open" | "closed" | "ended";
  label: string;
  cta: string;
};

/** Registration state from the data the public snapshot already carries. */
function featuredCardState(item: FeaturedEvent, now = new Date()): FeaturedCardState {
  if (item.date) {
    const start = new Date(`${item.date}T00:00:00`);
    if (start < new Date(now.toDateString())) {
      return { key: "ended", label: "Ended", cta: "View event" };
    }
  }
  if (item.registration_path) {
    return { key: "open", label: "Registration open", cta: "Register" };
  }
  return { key: "closed", label: "Registrations not opened yet", cta: "View event" };
}

/** Banner card only: never invokes ad delivery or dismissal. */
export function PublicFeaturedEventCard({ item }: { item: FeaturedEvent }) {
  const [failed, setFailed] = useState(false);
  const [showUnavailable, setShowUnavailable] = useState(false);
  const state = featuredCardState(item);
  const kind = item.kind === "event" ? "Event" : "Tournament";
  const date = item.date
    ? new Date(`${item.date}T00:00:00`).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;
  const content = (
    <>
      <span className="public-featured-media">
        <img
          src={failed ? DEFAULT_EVENT_BANNER : item.banner_url || DEFAULT_EVENT_BANNER}
          alt=""
          decoding="async"
          onError={() => setFailed(true)}
        />
        <span className="public-featured-kind">{kind}</span>
        <span className={`public-featured-status public-featured-status-${state.key}`}>
          {state.label}
        </span>
      </span>
      <span className="public-featured-body">
        <span className="public-featured-title">{item.name}</span>
        {date && (
          <span className="public-featured-info">
            <span>
              <CalendarDays aria-hidden />
              {date}
            </span>
          </span>
        )}
        <span
          className={`public-featured-action${state.key === "open" ? "" : " public-featured-action-secondary"}`}
        >
          {state.cta}
          <ArrowRight aria-hidden />
        </span>
      </span>
    </>
  );
  const label = `${item.name}. ${kind}${date ? `, ${date}` : ""}. ${state.label}. ${state.cta}.`;
  return (
    <div className="public-featured-item">
      {item.registration_path ? (
        <Button variant="ghost" asChild className="public-featured-card">
          <a href={item.registration_path} aria-label={label}>
            {content}
          </a>
        </Button>
      ) : (
        <Button
          variant="ghost"
          className="public-featured-card"
          onClick={() => setShowUnavailable(true)}
          aria-label={label}
        >
          {content}
        </Button>
      )}
      {showUnavailable && (
        <p role="status" className="public-featured-notice">
          Registrations have not opened for {item.name} yet.
        </p>
      )}
    </div>
  );
}
