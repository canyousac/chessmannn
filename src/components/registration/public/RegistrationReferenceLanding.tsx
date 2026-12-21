import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  Globe2,
  Info,
  Instagram,
  MapPin,
  Navigation,
  Share2,
  Ticket,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { RegistrationReferenceShell } from "./RegistrationReferenceShell";
import { VerifiedOrganiserBadge } from "./VerifiedOrganiserBadge";
import { WhatsappLogo } from "./WhatsappLogo";
import type { PublicLandingTarget } from "./PublicEventLanding";
import { sanitizeWhatsappUrl } from "@/lib/events/event-details";
import { DEFAULT_EVENT_BANNER } from "@/lib/events/default-banner";
import { EventMarkdown } from "@/lib/markdown/eventMarkdown";

const statusLabels = {
  open: null,
  closed: "Registrations are closed",
  draft: "Registration not open yet",
  completed: "Registrations are closed",
} as const;

// Right-column card fitting: cards stay beside the banner only while they fit
// its height; the rest drop into the full-width row below it.
const BESIDE_GAP = 16;
const MIN_BANNER_H = 250;
const MAX_BANNER_H = 720;

// True only when the clamped body actually hides content, so the fade and
// "Read more" never appear on text that already fits.
function useTruncated(open: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [truncated, setTruncated] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof ResizeObserver === "undefined") {
      setTruncated(true);
      return;
    }
    const measure = () => {
      if (open) {
        setTruncated(false);
        return;
      }
      setTruncated(el.scrollHeight > el.clientHeight + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [open]);
  return { ref, truncated };
}

export function RegistrationReferenceLanding({
  target,
  onRegister,
  onShare,
  onDirections,
}: {
  target: PublicLandingTarget;
  onRegister: () => void;
  onShare: () => void;
  onDirections: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [termsExpanded, setTermsExpanded] = useState(false);
  const descClamp = useTruncated(expanded);
  const termsClamp = useTruncated(termsExpanded);
  const closed = statusLabels[target.registration.status];
  const whatsapp = sanitizeWhatsappUrl(target.whatsappUrl);
  const initial = target.organizer.name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
  const venue = target.location.venue ?? "To be announced";
  const format = target.eventType ?? target.category;
  const bannerRef = useRef<HTMLDivElement | null>(null);
  const sideRef = useRef<HTMLDivElement | null>(null);
  const [bannerRatio, setBannerRatio] = useState<number | null>(null);
  const [wide, setWide] = useState(false);
  const [fitToken, setFitToken] = useState(0);
  const [besideCount, setBesideCount] = useState<number | null>(null);

  // The banner and its card stack share one row only above 1000px.
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1001px)");
    const sync = () => setWide(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  const syncBannerRatio = (image: HTMLImageElement | null) => {
    if (image?.complete && image.naturalWidth && image.naturalHeight) {
      setBannerRatio(image.naturalWidth / image.naturalHeight);
    }
  };

  // Refit when the banner media or the card content changes.
  useEffect(() => {
    setFitToken((token) => token + 1);
  }, [target.bannerUrl, target.description, target.terms, expanded, termsExpanded]);

  // Pass 1: put every card back beside the banner so heights are natural.
  useLayoutEffect(() => {
    setBesideCount(null);
  }, [fitToken, bannerRatio, wide]);

  // Pass 2: keep beside the banner only the cards that fit its height;
  // everything else drops into the full-width row below it.
  useLayoutEffect(() => {
    if (besideCount !== null || !wide || !bannerRatio) return;
    const banner = bannerRef.current;
    const side = sideRef.current;
    if (!banner || !side) return;
    const width = banner.clientWidth;
    if (!width) return;
    const bannerHeight = Math.min(Math.max(width / bannerRatio, MIN_BANNER_H), MAX_BANNER_H);
    const cards = Array.from(side.children) as HTMLElement[];
    let fitting = 0;
    let used = 0;
    for (let index = 0; index < cards.length; index += 1) {
      const needed =
        index === 0 ? cards[index].offsetHeight : used + BESIDE_GAP + cards[index].offsetHeight;
      if (needed > bannerHeight) break;
      used = needed;
      fitting = index + 1;
    }
    const next = Math.min(Math.max(fitting, 1), cards.length);
    setBesideCount(next === cards.length ? null : next);
  }, [besideCount, bannerRatio, wide, fitToken]);

  // Re-measure when the banner width changes or fonts finish loading.
  useEffect(() => {
    const banner = bannerRef.current;
    if (!banner) return;
    let lastWidth = banner.clientWidth;
    const observer = new ResizeObserver(() => {
      const width = banner.clientWidth;
      if (width !== lastWidth) {
        lastWidth = width;
        setFitToken((token) => token + 1);
      }
    });
    observer.observe(banner);
    if (document.fonts) {
      document.fonts.ready.then(() => setFitToken((token) => token + 1));
    }
    return () => observer.disconnect();
  }, []);

  const showBeside = (index: number) => besideCount === null || besideCount >= index;

  const aboutCard = (
    <section className="card sec c1">
      <h3>
        <Info className="i" />
        {wide ? "Event details" : `About the ${target.category.toLowerCase()}`}
      </h3>
      <div
        ref={descClamp.ref}
        className={`clamp${expanded ? " open" : ""}${
          descClamp.truncated && !expanded ? " fading" : ""
        }`}
      >
        {target.description ? (
          <EventMarkdown source={target.description} />
        ) : (
          "Details will be shared by the organizer."
        )}
      </div>
      {target.description && target.description.length > 150 && (
        <Button className="more" variant="link" onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show less" : "Read more"}
        </Button>
      )}
    </section>
  );
  const venueCard = (
    <section className="card dark dk">
      <div className="t">
        <span className="tl">Venue</span>
        <span className="ico">
          <MapPin className="i" />
        </span>
      </div>
      <div className="big">{venue}</div>
      <div className="s">{target.location.city}</div>
      {target.directionsUrl && (
        <Button className="rb" aria-label="Get directions" onClick={onDirections}>
          <Navigation className="i" />
        </Button>
      )}
    </section>
  );
  const formatCard = (
    <section className="card fmt">
      <div className="t">
        <span className="tl">Format</span>
        <span className="ico">
          <Ticket className="i" />
        </span>
      </div>
      <div className="big2">{format}</div>
      <div className="chips">
        {target.languages.map((language) => (
          <i key={language}>{language}</i>
        ))}
      </div>
    </section>
  );
  const factsCard = (
    <div className="card b1">
      {venueCard}
      {formatCard}
    </div>
  );
  const scheduleCard = (
    <div className="desktop-facts">
      <section className="card fmt date-card">
        <div className="t">
          <span className="tl">Date</span>
          <span className="ico">
            <CalendarDays className="i" />
          </span>
        </div>
        <div className="big2">{target.date ?? "To be announced"}</div>
        {target.startTime && (
          <div className="date-time">
            {target.startTime}
            {target.endTime ? ` – ${target.endTime}` : ""}
          </div>
        )}
      </section>
      {formatCard}
    </div>
  );
  const termsCard = target.terms ? (
    <section className="card sec c2">
      <h3>
        <Info className="i" />
        Terms & conditions
      </h3>
      <div
        id="registration-terms"
        ref={termsClamp.ref}
        className={`clamp${termsExpanded ? " open" : ""}${
          termsClamp.truncated && !termsExpanded ? " fading" : ""
        }`}
      >
        <EventMarkdown source={target.terms} />
      </div>
      <Button
        type="button"
        className="more"
        variant="link"
        aria-controls="registration-terms"
        aria-expanded={termsExpanded}
        onClick={() => setTermsExpanded((value) => !value)}
      >
        {termsExpanded ? "Show less" : "Read more"}
      </Button>
    </section>
  ) : null;
  const cards = wide
    ? [scheduleCard, venueCard, aboutCard, ...(termsCard ? [termsCard] : [])]
    : [aboutCard, factsCard, ...(termsCard ? [termsCard] : [])];
  const anyBelow = besideCount !== null && besideCount < cards.length;
  return (
    <RegistrationReferenceShell>
      <main id="v1">
        <p className="eyebrow">Hosted by {target.organizer.name}</p>
        <header className="hd">
          <div className="ttl">
            <h1>{target.title}</h1>
            <span className="tag">
              <Ticket className="i" /> {format}
            </span>
          </div>
          <div className="hr">
            {target.attendees && target.attendees.people.length > 0 ? (
              <div
                className="stk"
                role="img"
                aria-label={`${target.attendees.total} registered players`}
              >
                {target.attendees.people.slice(0, 4).map((person, index) => (
                  <i key={person.id} title={person.name}>
                    <PlayerAvatar
                      name={person.name}
                      photoUrl={person.avatarUrl}
                      className="stk-av"
                    />
                  </i>
                ))}
                {target.attendees.total > 4 ? (
                  <i className="m">+{target.attendees.total - 4}</i>
                ) : null}
              </div>
            ) : null}
            <Button className="btn" variant="ghost" onClick={onShare}>
              <Share2 className="i" />
              <span>Share</span>
            </Button>
            <Button className="btn pri" disabled={closed !== null} onClick={onRegister}>
              {closed ?? "Register now"}
            </Button>
          </div>
        </header>
        <section className="mi" aria-label="Event details">
          {target.date && (
            <div className="c">
              <CalendarDays className="i" />
              <div>
                <b>{target.date}</b>
                <span>{target.startTime}</span>
              </div>
            </div>
          )}
          {(target.location.venue || target.location.city) &&
            (target.directionsUrl ? (
              <a
                className="c"
                href={target.directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Get directions to ${venue}`}
              >
                <MapPin className="i" />
                <div>
                  <b>{venue}</b>
                  <span>
                    {target.location.city}
                    <Navigation className="i go" />
                  </span>
                </div>
              </a>
            ) : (
              <div className="c">
                <MapPin className="i" />
                <div>
                  <b>{venue}</b>
                  <span>{target.location.city}</span>
                </div>
              </div>
            ))}
          <div className="row2">
            <Ticket className="i" />
            <b>{format}</b>
            <span className="chips">
              {target.languages.map((language) => (
                <i key={language}>{language}</i>
              ))}
            </span>
          </div>
        </section>
        <div className="bento">
          <section className="card a1" aria-label="Event poster">
            <div
              ref={bannerRef}
              className="banner"
              role="img"
              style={bannerRatio ? { aspectRatio: String(bannerRatio) } : undefined}
              aria-label={target.bannerUrl ? `${target.title} poster` : "Event poster"}
            >
              <img
                ref={syncBannerRatio}
                onLoad={(event) => syncBannerRatio(event.currentTarget)}
                src={target.bannerUrl?.trim() || DEFAULT_EVENT_BANNER}
                alt=""
                onError={(event) => {
                  const image = event.currentTarget;
                  if (image.getAttribute("src") !== DEFAULT_EVENT_BANNER) {
                    image.src = DEFAULT_EVENT_BANNER;
                  }
                }}
              />
            </div>
          </section>
          <div className="side" ref={sideRef}>
            {cards.map((card, index) =>
              showBeside(index + 1) ? (
                <div key={index} className="landing-card-slot">
                  {card}
                </div>
              ) : null,
            )}
          </div>
          {anyBelow ? (
            <div className="below">
              {cards.map((card, index) =>
                !showBeside(index + 1) ? (
                  <div key={index} className="landing-card-slot">
                    {card}
                  </div>
                ) : null,
              )}
            </div>
          ) : null}
          <section className="card b2 join">
            <span className="live">
              <i />
              {closed ?? "Registration open"}
            </span>
            <h2 className="ct jt">Join the event</h2>
            <div className={`pn ${target.attendees ? "" : "pn-single"}`}>
              <div>
                <div className="r">
                  <span className="ico">
                    <Ticket className="i" />
                  </span>
                  Entry
                </div>
                <b>{target.registration.priceLabel ?? "—"}</b>
                <small>{target.category === "Event" ? "event registration" : "per entry"}</small>
              </div>
              {target.attendees && (
                <div>
                  <div className="r">
                    <span className="ico">
                      <Users className="i" />
                    </span>
                    Players
                  </div>
                  <b>{target.attendees.total}</b>
                  <small>registered</small>
                </div>
              )}
            </div>
            <div className="jb">
              <div className="att">
                {target.attendees?.total ? `${target.attendees.total} going` : null}
              </div>
              <Button className="cta w" disabled={closed !== null} onClick={onRegister}>
                {closed ?? "Register now"}
                <Navigation className="i" />
              </Button>
            </div>
          </section>
          <section className="card b3">
            <div className="hostbar">
              <div className="hv">
                <span className="hav">
                  {target.organizer.avatarUrl ? (
                    <img src={target.organizer.avatarUrl} alt="" />
                  ) : (
                    initial
                  )}
                </span>
                <div>
                  <span className="lab">Hosted by</span>
                  <b>
                    {target.organizer.name}
                    <VerifiedOrganiserBadge verified={target.organizer.verified} />
                  </b>
                </div>
              </div>
              <div className="soc">
                {target.organizer.instagramUrl && (
                  <a
                    href={target.organizer.instagramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Instagram"
                  >
                    <Instagram className="i" />
                  </a>
                )}
                {target.organizer.websiteUrl && (
                  <a
                    href={target.organizer.websiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Website"
                  >
                    <Globe2 className="i" />
                  </a>
                )}
              </div>
              {whatsapp && (
                <a className="wab" href={whatsapp} target="_blank" rel="noopener noreferrer">
                  <WhatsappLogo className="h-4 w-auto" />
                  Join WhatsApp community
                </a>
              )}
            </div>
          </section>
        </div>
        <div className="stick">
          <div>
            <small>Entry Fee</small>
            <b>{target.registration.priceLabel ?? "—"}</b>
          </div>
          <Button className="cta" disabled={closed !== null} onClick={onRegister}>
            {closed ?? "Register now"}
          </Button>
        </div>
      </main>
    </RegistrationReferenceShell>
  );
}
