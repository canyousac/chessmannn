// Mobile public landing screen (screen 1 of the approved mobile reference).
//
// Presentation only. Every value arrives through the same `PublicLandingTarget`
// the desktop landing page uses, so tournament and event registrations share
// one adapter and one source of truth.

import { useEffect, useRef, useState } from "react";
import { EventAttendees } from "@/components/registration/public/event/EventAttendees";
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  Clock,
  Languages as LanguagesIcon,
  Lock,
  MapPin,
  Navigation,
  Share2,
  Ticket,
  User,
  Instagram,
  Globe,
} from "lucide-react";

import { MobilePrimaryButton, MobileScreen } from "./MobileScreen";
import { CommunityWhatsapp } from "@/components/registration/public/CommunityWhatsapp";
import { VerifiedOrganiserBadge } from "@/components/registration/public/VerifiedOrganiserBadge";
import type { PublicLandingTarget } from "@/components/registration/public/PublicEventLanding";
import { EventMarkdown } from "@/lib/markdown/eventMarkdown";

const CLOSED_LABELS: Record<string, string | null> = {
  open: null,
  closed: "Registrations are closed",
  draft: "Registration not open yet",
  completed: "Registrations are closed",
};

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function ExpandableBody({
  text,
  lines = 4,
  bodyClassName = "rm-about-body",
}: {
  text: string;
  /** Visible lines before the rest moves behind "Read more". */
  lines?: number;
  bodyClassName?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Measure real layout instead of guessing character counts: only show
  // "Read more" when the text actually exceeds the visible line budget.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      if (expanded) return;
      setOverflows(el.scrollHeight > el.clientHeight + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, expanded, lines]);

  return (
    <div>
      <div
        ref={ref}
        tabIndex={expanded ? 0 : undefined}
        className={`${bodyClassName}${overflows && !expanded ? " fading" : ""}`}
        style={
          expanded
            ? { maxHeight: "14rem", overflowY: "auto", scrollbarGutter: "stable" }
            : { maxHeight: `${lines * 1.6}em`, overflow: "hidden" }
        }
      >
        <EventMarkdown source={text} />
      </div>
      {overflows ? (
        <button
          type="button"
          aria-expanded={expanded}
          className="rm-read-more"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "Show less" : "Read more"}
          <ChevronDown
            aria-hidden="true"
            size={13}
            style={{ transform: expanded ? "rotate(180deg)" : undefined }}
          />
        </button>
      ) : null}
    </div>
  );
}

export interface MobileLandingProps {
  target: PublicLandingTarget;
  onRegister: () => void;
  onShare?: () => void;
  onDirections?: () => void;
  onBack?: () => void;
}

export function MobileLanding({
  target,
  onRegister,
  onShare,
  onDirections,
  onBack,
}: MobileLandingProps) {
  const closedLabel = CLOSED_LABELS[target.registration.status] ?? null;
  const venue = [target.location.venue, target.location.city].filter(Boolean).join(", ");
  const timeLabel = [target.startTime, target.endTime].filter(Boolean).join(" – ");

  return (
    <MobileScreen
      footer={
        <MobilePrimaryButton
          label={closedLabel ?? "Register Now"}
          onClick={onRegister}
          disabled={closedLabel !== null}
          footnote={
            <>
              <Lock aria-hidden="true" size={11} />
              {closedLabel
                ? "Contact the organizer for details"
                : "Secure registration · No account needed"}
            </>
          }
        />
      }
    >
      <div className="rm-hero-wrap" style={{ marginTop: 12 }}>
        {target.bannerUrl ? (
          <img src={target.bannerUrl} alt={target.title} />
        ) : (
          <div className="rm-hero-fallback" />
        )}
        {onBack ? (
          <button type="button" className="rm-hero-back" onClick={onBack}>
            <ChevronLeft aria-hidden="true" size={15} />
            Back
          </button>
        ) : null}
        {onShare ? (
          <button
            type="button"
            className="rm-hero-share"
            onClick={onShare}
            aria-label="Share this registration link"
          >
            <Share2 aria-hidden="true" size={15} />
          </button>
        ) : null}
      </div>

      <div className="rm-badge-head">
        <span className="rm-badge">{target.category}</span>
      </div>
      <h1 className="rm-event-title">{target.title}</h1>

      {target.date ? (
        <div className="rm-info-row">
          <span className="rm-info-ic">
            <Calendar aria-hidden="true" size={17} />
          </span>
          <div>
            <p className="rm-info-main">{target.date}</p>
            {target.eventType ? <p className="rm-info-sub">{target.eventType}</p> : null}
          </div>
        </div>
      ) : null}

      {timeLabel ? (
        <div className="rm-info-row">
          <span className="rm-info-ic">
            <Clock aria-hidden="true" size={17} />
          </span>
          <div>
            <p className="rm-info-main">{timeLabel}</p>
          </div>
        </div>
      ) : null}

      {venue ? (
        <div className="rm-info-row">
          <span className="rm-info-ic">
            <MapPin aria-hidden="true" size={17} />
          </span>
          <div>
            <p className="rm-info-main">{target.location.venue ?? venue}</p>
            {target.location.city ? <p className="rm-info-sub">{target.location.city}</p> : null}
            {target.directionsUrl && onDirections ? (
              <button type="button" className="rm-read-more" onClick={onDirections}>
                <Navigation aria-hidden="true" size={12} />
                Get directions
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {target.registration.priceLabel ? (
        <div className="rm-info-row">
          <span className="rm-info-ic">
            <Ticket aria-hidden="true" size={17} />
          </span>
          <div>
            <p className="rm-info-main">{target.registration.priceLabel}</p>
            <p className="rm-info-sub">Entry fee</p>
          </div>
        </div>
      ) : null}

      {target.languages.length > 0 ? (
        <div className="rm-info-row">
          <span className="rm-info-ic">
            <LanguagesIcon aria-hidden="true" size={17} />
          </span>
          <div>
            {target.languages.map((language) => (
              <span className="rm-lang-chip" key={language}>
                {language}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {target.attendees?.total ? (
        <div style={{ margin: "8px 0" }}>
          <EventAttendees attendees={target.attendees} />
        </div>
      ) : null}

      <div className="rm-card" style={{ marginTop: 8 }}>
        <p className="rm-about-title">About this {target.category.toLowerCase()}</p>
        {target.eventType ? <p className="rm-about-sub">{target.eventType}</p> : null}
        {target.description ? (
          <ExpandableBody text={target.description} />
        ) : (
          <p className="rm-about-meta">Details will be shared by the organizer.</p>
        )}
      </div>

      <div className="rm-card" style={{ marginTop: 12 }}>
        <p className="rm-about-title" style={{ marginBottom: 10 }}>
          Hosted by
        </p>
        <div className="rm-host-row">
          {target.organizer.avatarUrl ? (
            <img
              className="rm-host-avatar"
              src={target.organizer.avatarUrl}
              alt=""
              style={{ objectFit: "cover" }}
            />
          ) : (
            <span className="rm-host-avatar">
              {initials(target.organizer.name) || <User aria-hidden="true" size={16} />}
            </span>
          )}
          <div style={{ minWidth: 0 }}>
            <div className="rm-host-name-row">
              <p className="rm-host-name">
                {target.organizer.name}
                <VerifiedOrganiserBadge verified={target.organizer.verified} />
              </p>
            </div>
            {target.organizer.tagline ? (
              <p className="rm-info-sub">{target.organizer.tagline}</p>
            ) : null}
            {target.organizer.instagramUrl || target.organizer.websiteUrl ? (
              <div className="mt-2.5 flex items-center gap-2">
                {target.organizer.instagramUrl ? (
                  <a
                    href={target.organizer.instagramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${target.organizer.name} on Instagram`}
                    title="Instagram"
                    className="flex size-9 items-center justify-center rounded-full border border-border bg-muted text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <Instagram size={17} aria-hidden="true" />
                  </a>
                ) : null}
                {target.organizer.websiteUrl ? (
                  <a
                    href={target.organizer.websiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${target.organizer.name} website`}
                    title="Website"
                    className="flex size-9 items-center justify-center rounded-full border border-border bg-muted text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <Globe size={17} aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <CommunityWhatsapp url={target.whatsappUrl} variant="mobile" />

      {target.terms ? (
        <div className="rm-card rm-card-last" style={{ marginTop: 12 }}>
          <p className="rm-about-title" style={{ marginBottom: 8 }}>
            Terms &amp; Conditions
          </p>
          <ExpandableBody text={target.terms} lines={3} bodyClassName="rm-terms-body" />
        </div>
      ) : (
        <div style={{ height: 20 }} />
      )}
    </MobileScreen>
  );
}
