import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  Clock,
  ShieldCheck,
  Ticket,
  Trophy,
  User,
  X,
  CalendarPlus,
  Check,
  Download,
  Navigation,
  Printer,
  Share2,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";

import { PublicResultsHeader } from "@/components/public/PublicResultsHeader";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { WhatsappLogo } from "@/components/registration/public/WhatsappLogo";
import { sanitizeWhatsappUrl } from "@/lib/events/event-details";
import { registerAnotherPlayerPath } from "@/lib/registration/public-link";
import "./status-confirmation.css";
import { TicketQr } from "@/components/ticket";
import { Button } from "@/components/ui/button";
import { participantPaymentStatusLabel } from "@/lib/payment";
import {
  buildCalendarEvent,
  calendarFileName,
  downloadCalendarEvent,
} from "@/lib/registration/calendarEvent";
import { venueDirectionsUrl, venueMapEmbedUrl } from "@/lib/registration/publicLandingTarget";
import type { PublicRegistrationStatus } from "@/services/registration/registrationConfirmation.functions";

interface StatusConfirmationProps {
  status: PublicRegistrationStatus;
  token: string;
  registerAgainHref?: string | null;
  banner?: React.ReactNode;
}

function publicStatusUrl(token: string): string {
  return `/status/${token}`;
}

function paymentLabel(status: PublicRegistrationStatus): string {
  if (status.paymentStatus === "approved") return "Verified";
  if (status.paymentStatus) {
    return participantPaymentStatusLabel(status.paymentStatus, { method: status.paymentMethod });
  }
  return status.confirmation.paymentRequired ? "Not submitted" : "Not required";
}

function useReferrerRegistrationPath(): string | null {
  const [href, setHref] = useState<string | null>(null);

  useEffect(() => {
    if (!document.referrer) return;
    try {
      const referrer = new URL(document.referrer);
      if (referrer.origin !== window.location.origin) return;
      if (!/^\/(register|event)\//.test(referrer.pathname)) return;
      setHref(referrer.pathname + referrer.search);
    } catch {
      // An invalid or external referrer cannot be used for registration.
    }
  }, []);

  return href;
}

export function StatusConfirmation({
  status,
  token,
  registerAgainHref: registerAgainHrefProp = null,
  banner,
}: StatusConfirmationProps) {
  const passRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [communityVisible, setCommunityVisible] = useState(true);
  const referrerHref = useReferrerRegistrationPath();
  const registerAgainHref = registerAnotherPlayerPath(
    registerAgainHrefProp ?? status.registerPath ?? referrerHref,
  );

  const reference = status.registrationNumber ?? "Pending";
  const registrationName = status.tournamentName ?? status.eventName ?? "your event";
  const organizer = status.organization?.name ?? "Organizer";
  const passType = status.tournamentName ? "Tournament Pass" : "Registration Pass";
  const url = publicStatusUrl(token);
  const submitted = new Date(status.submittedAt).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const payment = paymentLabel(status);
  const paid = status.paymentStatus === "approved";
  const directions = status.venue
    ? venueDirectionsUrl([status.venue.name, status.venue.address], status.venue.mapsUrl)
    : null;
  const mapEmbed = status.venue
    ? venueMapEmbedUrl([status.venue.name, status.venue.address])
    : null;

  const download = useCallback(async () => {
    const node = passRef.current;
    if (!node) return;
    setBusy(true);
    try {
      setExpanded(true);
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
      const { toPng } = await import("html-to-image");
      const dataUrl = await toPng(node, {
        pixelRatio: 2,
        cacheBust: true,
        backgroundColor: getComputedStyle(node).backgroundColor,
      });
      const anchor = document.createElement("a");
      anchor.href = dataUrl;
      anchor.download = `ticket-${reference}.png`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch {
      toast.error("Could not create the image. Try printing the pass instead.");
    } finally {
      setExpanded(expanded);
      setBusy(false);
    }
  }, [reference, expanded]);

  const share = useCallback(async () => {
    try {
      const shareUrl = new URL(url, window.location.origin).toString();
      if (typeof navigator.share === "function") {
        await navigator.share({
          title: `${registrationName} — registration ${reference}`,
          url: shareUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      toast.success("Link copied");
    } catch {
      // Sharing was cancelled by the visitor.
    }
  }, [reference, registrationName, url]);

  // Calendar event built from the same authoritative schedule + venue the page
  // already displays — identical source to the mobile confirmation. No
  // schedule → no button (never a placeholder event).
  const schedule = status.schedule;
  const shareUrl =
    typeof window === "undefined" ? url : new URL(url, window.location.origin).toString();
  const calendarReady = Boolean(schedule?.startDate);

  const addToCalendar = useCallback(() => {
    if (!schedule?.startDate) return;
    const ics = buildCalendarEvent({
      uid: `registration-${token}@chessmanager`,
      title: registrationName,
      startDate: schedule.startDate,
      endDate: schedule.endDate,
      startTime: schedule.startTime,
      venueName: status.venue?.name ?? null,
      venueAddress: status.venue?.address ?? null,
      description: [`Registration ${reference}`, shareUrl].join("\n"),
    });
    if (!ics) {
      toast.error("Calendar details are not available for this event.");
      return;
    }
    downloadCalendarEvent(ics, calendarFileName(registrationName));
  }, [reference, registrationName, schedule, shareUrl, status.venue, token]);

  const community = sanitizeWhatsappUrl(status.communityWhatsappUrl);
  const start = schedule?.startDate
    ? new Date(`${schedule.startDate.slice(0, 10)}T12:00:00`)
    : null;
  const end = schedule?.endDate ? new Date(`${schedule.endDate.slice(0, 10)}T12:00:00`) : start;
  const validStart = start && !Number.isNaN(start.getTime()) ? start : null;
  const validEnd = end && !Number.isNaN(end.getTime()) ? end : validStart;
  const shortDate = (date: Date) =>
    date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  const days = validStart
    ? new Date(validStart.getFullYear(), validStart.getMonth() + 1, 0).getDate()
    : 0;
  const offset = validStart
    ? (new Date(validStart.getFullYear(), validStart.getMonth(), 1).getDay() + 6) % 7
    : 0;
  const confirmedTag = (
    <span className="sc-tag">
      <Check aria-hidden="true" />
      Confirmed
    </span>
  );

  return (
    <div className="status-confirmation">
      <div className="sc-shell">
        <PublicResultsHeader appearanceControls showMarketingNav={false} />
        <main className="sc-main">
          {banner ? <div className="no-print">{banner}</div> : null}
          <p className="sc-eyebrow">Your registration for {registrationName} is confirmed</p>
          <header className="sc-head">
            <div className="sc-title">
              <h1>You&apos;re all set</h1>
              {confirmedTag}
            </div>
            <div className="sc-head-actions">
              {status.playerName ? (
                <PlayerAvatar
                  name={status.playerName}
                  avatarSlug={status.playerAvatarSlug}
                  className="sc-avatar"
                />
              ) : null}
              {registerAgainHref ? (
                <Button asChild variant="secondary" className="sc-pill">
                  <a href={registerAgainHref}>
                    <UserPlus aria-hidden="true" />
                    <span>Register another player</span>
                  </a>
                </Button>
              ) : null}
            </div>
          </header>
          <div className="sc-bento">
            <section
              ref={passRef}
              className={`sc-card sc-pass ${expanded ? "sc-expanded" : "sc-collapsed"}`}
              aria-label="Registration pass"
            >
              <Button
                variant="ghost"
                className="sc-compact"
                onClick={() => setExpanded(!expanded)}
                aria-expanded={expanded}
                aria-controls="sc-pass-body"
              >
                <TicketQr
                  value={url}
                  size={52}
                  frameWidth={64}
                  caption={null}
                  className="sc-thumb"
                />
                <span className="sc-compact-copy">
                  <span className="sc-cap">REGISTRATION PASS</span>
                  <strong className="sc-mono">{reference}</strong>
                  {confirmedTag}
                </span>
                <span className="sc-view">
                  {expanded ? "Close" : "Tap to view"}
                  <ChevronDown aria-hidden="true" />
                </span>
              </Button>
              <div id="sc-pass-body" className="sc-pass-body">
                <div className="sc-card-head">
                  <h2>{passType}</h2>
                  <span className="sc-blue-tag">{registrationName}</span>
                </div>
                <div className="sc-pass-grid">
                  <div>
                    <dl className="sc-fields">
                      <div>
                        <dt>
                          <span className="sc-icon">
                            <Ticket />
                          </span>
                          Registration ID
                        </dt>
                        <dd className="sc-mono">{reference}</dd>
                      </div>
                      <div>
                        <dt>
                          <span className="sc-icon">
                            <User />
                          </span>
                          Player
                        </dt>
                        <dd>{status.playerName ?? "—"}</dd>
                      </div>
                      <div>
                        <dt>
                          <span className="sc-icon">
                            <Trophy />
                          </span>
                          {status.tournamentName ? "Tournament" : "Event"}
                        </dt>
                        <dd>{registrationName}</dd>
                      </div>
                      <div>
                        <dt>
                          <span className="sc-icon">
                            <ShieldCheck />
                          </span>
                          Payment
                        </dt>
                        <dd className={paid ? "sc-payment-ok" : ""}>
                          {paid ? <Check /> : null}
                          {payment}
                        </dd>
                      </div>
                    </dl>
                    <div className="sc-registered">
                      <Clock aria-hidden="true" />
                      <span>Registered</span>
                      <strong>{submitted}</strong>
                    </div>
                    <div className="sc-issuer">
                      {status.organization?.logoUrl ? (
                        <img src={status.organization.logoUrl} alt="" />
                      ) : (
                        <span className="sc-org-avatar">{organizer.slice(0, 2).toUpperCase()}</span>
                      )}
                      <span>
                        Issued by <strong>{organizer}</strong>
                      </span>
                    </div>
                  </div>
                  <div className="sc-qr-panel">
                    <div className="sc-qr-label">
                      Scan at venue<span className="sc-blue-tag">Confirmed</span>
                    </div>
                    <TicketQr value={url} size={152} caption={null} className="sc-qr" />
                    <div className="sc-qr-bottom">
                      <div>
                        <strong className="sc-mono">{reference}</strong>
                        <small>Show this pass at the venue</small>
                      </div>
                      <Button
                        size="icon"
                        className="sc-round no-print"
                        disabled={busy}
                        onClick={() => void download()}
                        aria-label="Download pass"
                      >
                        <Download />
                      </Button>
                    </div>
                  </div>
                </div>
                <p className="sc-note">Scan the QR to open your live registration status.</p>
              </div>
            </section>
            {calendarReady && validStart ? (
              <section className="sc-card sc-schedule no-print">
                <div className="sc-card-head">
                  <h2>
                    Event
                    <br />
                    Schedule
                  </h2>
                  <span className="sc-blue-tag">
                    {validStart.toLocaleDateString(undefined, { month: "short", year: "numeric" })}
                  </span>
                </div>
                <div className="sc-facts">
                  <dl>
                    <div>
                      <dt>Starts</dt>
                      <dd>{shortDate(validStart)}</dd>
                    </div>
                    {validEnd ? (
                      <div>
                        <dt>Ends</dt>
                        <dd>{shortDate(validEnd)}</dd>
                      </div>
                    ) : null}
                    {schedule?.startTime ? (
                      <div>
                        <dt>Time</dt>
                        <dd>{schedule.startTime}</dd>
                      </div>
                    ) : null}
                  </dl>
                  <div className="sc-calendar" aria-hidden="true">
                    {"MTWTFSS".split("").map((day, i) => (
                      <span className="sc-calendar-label" key={`h${i}`}>
                        {day}
                      </span>
                    ))}
                    {Array.from({ length: offset }, (_, i) => (
                      <span key={`b${i}`} />
                    ))}
                    {Array.from({ length: days }, (_, i) => {
                      const day = i + 1;
                      const date = new Date(validStart.getFullYear(), validStart.getMonth(), day);
                      const selected =
                        day === validStart.getDate() || date.getTime() === validEnd?.getTime();
                      const inRange = date >= validStart && validEnd && date <= validEnd;
                      return (
                        <span
                          key={day}
                          className={selected ? "sc-date-selected" : inRange ? "sc-date-range" : ""}
                        >
                          {day}
                        </span>
                      );
                    })}
                  </div>
                </div>
                <Button className="sc-calendar-cta" onClick={addToCalendar}>
                  <CalendarPlus />
                  Add to calendar
                </Button>
              </section>
            ) : null}
            {calendarReady && validStart ? (
              <div className="sc-mobile-schedule no-print">
                <CalendarDays />
                <div>
                  <strong>
                    {shortDate(validStart)}
                    {validEnd && validEnd.getTime() !== validStart.getTime()
                      ? ` – ${shortDate(validEnd)}`
                      : ""}
                  </strong>
                  <span>
                    {validStart.getFullYear()}
                    {schedule?.startTime ? ` · ${schedule.startTime}` : ""}
                  </span>
                </div>
                <Button className="sc-blue-tag" onClick={addToCalendar}>
                  Add to calendar
                </Button>
              </div>
            ) : null}
            {status.venue?.name ? (
              <section className="sc-card sc-venue no-print">
                <div className="sc-card-head">
                  <h2>Venue</h2>
                  {directions ? (
                    <Button asChild className="sc-blue-tag">
                      <a href={directions} target="_blank" rel="noreferrer">
                        Open in Maps
                      </a>
                    </Button>
                  ) : null}
                </div>
                {mapEmbed ? (
                  <div className="sc-map">
                    <iframe
                      src={mapEmbed}
                      title={`Map showing ${status.venue.name}`}
                      loading="lazy"
                      referrerPolicy="no-referrer-when-downgrade"
                    />
                  </div>
                ) : null}
                <div className="sc-venue-info">
                  <div>
                    <strong>{status.venue.name}</strong>
                    {status.venue.address ? <small>{status.venue.address}</small> : null}
                  </div>
                  {directions ? (
                    <Button asChild size="icon" className="sc-round">
                      <a
                        href={directions}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="Get directions to the venue"
                      >
                        <Navigation />
                      </a>
                    </Button>
                  ) : null}
                </div>
              </section>
            ) : null}
            <section className="sc-card sc-actions no-print">
              <div className="sc-card-head">
                <h2>
                  Quick
                  <br />
                  actions
                </h2>
                <span className="sc-icon">
                  <ArrowUpRight />
                </span>
              </div>
              {registerAgainHref ? (
                <Button asChild variant="ghost" className="sc-action">
                  <a href={registerAgainHref}>
                    <span className="sc-icon">
                      <UserPlus />
                    </span>
                    <span>
                      <strong>Register another</strong>
                      <small>Add a new player</small>
                    </span>
                    <ArrowUpRight />
                  </a>
                </Button>
              ) : null}
              <Button
                variant="ghost"
                className="sc-action"
                disabled={busy}
                onClick={() => void download()}
              >
                <span className="sc-icon">
                  <Download />
                </span>
                <span>
                  <strong>{busy ? "Preparing…" : "Download pass"}</strong>
                  <small>Save your pass image</small>
                </span>
                <ArrowUpRight />
              </Button>
              <Button variant="ghost" className="sc-action" onClick={() => window.print()}>
                <span className="sc-icon">
                  <Printer />
                </span>
                <span>
                  <strong>Print pass</strong>
                  <small>Print or save as PDF</small>
                </span>
                <ArrowUpRight />
              </Button>
              <Button variant="ghost" className="sc-action" onClick={() => void share()}>
                <span className="sc-icon">
                  <Share2 />
                </span>
                <span>
                  <strong>Share</strong>
                  <small>Send this link</small>
                </span>
                <ArrowUpRight />
              </Button>
            </section>
            {community && communityVisible ? (
              <section className="sc-card sc-community no-print">
                <svg className="sc-coil" viewBox="0 0 200 126" aria-hidden="true">
                  <path d="M30 112C30 34 90 34 90 90 90 34 150 34 150 90 150 44 172 48 178 80" />
                </svg>
                <Button
                  size="icon"
                  variant="ghost"
                  className="sc-dismiss"
                  aria-label="Dismiss community invitation"
                  onClick={() => setCommunityVisible(false)}
                >
                  <X />
                </Button>
                <h3>Join the WhatsApp community</h3>
                <p>Stay connected for event updates, announcements and featured events.</p>
                <Button asChild className="sc-whatsapp">
                  <a href={community} target="_blank" rel="noopener noreferrer">
                    <WhatsappLogo className="h-4 w-auto" />
                    Join community
                  </a>
                </Button>
              </section>
            ) : null}
          </div>
          <p className="sc-keep no-print">
            Keep this link. It is the only way to check your status. Contact the organizer if
            anything looks wrong.
          </p>
        </main>
      </div>
    </div>
  );
}
