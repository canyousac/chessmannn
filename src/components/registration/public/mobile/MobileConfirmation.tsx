// Mobile public confirmation / status screen (the approved mobile reference).
//
// Presentation only. Every value arrives through the already-resolved
// `PublicRegistrationStatus` the desktop pass uses, so tournament and event
// registrations (including events with zero tournaments) share one payload.

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarPlus, Check, Download, Navigation, Printer, Share2, UserPlus } from "lucide-react";
import { toast } from "sonner";

import { TicketQr } from "@/components/ticket";
import { CommunityWhatsapp } from "@/components/registration/public/CommunityWhatsapp";
import { participantPaymentStatusLabel } from "@/lib/payment";
import { registerAnotherPlayerPath } from "@/lib/registration/public-link";
import { venueDirectionsUrl, venueMapEmbedUrl } from "@/lib/registration/publicLandingTarget";
import {
  buildCalendarEvent,
  calendarFileName,
  downloadCalendarEvent,
} from "@/lib/registration/calendarEvent";
import type { PublicRegistrationStatus } from "@/services/registration/registrationConfirmation.functions";

export interface MobileConfirmationProps {
  status: PublicRegistrationStatus;
  /** Public token — the QR target and the share link. */
  token: string;
  organizerName?: string | null;
  logoUrl?: string | null;
  /** Same-origin registration path to offer "Register another player". */
  registerAgainHref?: string | null;
  /** Optional organizer WhatsApp community link, rendered in page flow. */
  communityWhatsappUrl?: string | null;
}

function statusUrl(token: string): string {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return `${origin}/status/${token}`;
}

function paymentLabel(status: PublicRegistrationStatus): string {
  if (status.paymentStatus === "approved") return "Verified";
  if (status.paymentStatus)
    return participantPaymentStatusLabel(status.paymentStatus, { method: status.paymentMethod });
  return status.confirmation.paymentRequired ? "Not submitted" : "Not required";
}

// The public registration landing page is the single source of truth for the
// navigation destination: it builds a Maps search from "venue, city" and does
// not use any stored maps URL. We reuse the exact same builder and the same
// venue/city values, so both buttons open the same place.
function mapsHref(venue: PublicRegistrationStatus["venue"]): string | null {
  if (!venue) return null;
  return venueDirectionsUrl([venue.name, venue.address], venue.mapsUrl);
}

/** Same-origin registration page the visitor came from, when there is one. */
function useRegisterAgainHref(): string | null {
  const [href, setHref] = useState<string | null>(null);
  useEffect(() => {
    const referrer = document.referrer;
    if (!referrer) return;
    try {
      const url = new URL(referrer);
      if (url.origin !== window.location.origin) return;
      if (!/^\/(register|event)\//.test(url.pathname)) return;
      setHref(url.pathname + url.search);
    } catch {
      /* malformed referrer — no link */
    }
  }, []);
  return href;
}

export function MobileConfirmation({
  status,
  token,
  organizerName,
  logoUrl,
  registerAgainHref: registerAgainHrefProp = null,
  communityWhatsappUrl = null,
}: MobileConfirmationProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const passRef = useRef<HTMLDivElement>(null);
  const dragState = useRef({ startY: 0, dy: 0, dragging: false });

  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const referrerHref = useRegisterAgainHref();
  const registerAgainHref = registerAnotherPlayerPath(
    registerAgainHrefProp ?? status.registerPath ?? referrerHref,
  );

  useEffect(() => {
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
  }, []);

  const reference = status.registrationNumber ?? "Pending";
  const eventName = status.tournamentName ?? organizerName ?? "your event";
  const brand = organizerName ?? status.organization?.name ?? "Organizer";
  const url = statusUrl(token);
  const paid = status.paymentStatus === "approved";
  const submitted = new Date(status.submittedAt).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const venue = status.venue;
  const directions = mapsHref(venue);
  // Same venue/city parts as the directions link — one location source.
  const mapEmbed = venue ? venueMapEmbedUrl([venue.name, venue.address]) : null;

  const closeSheet = useCallback(() => {
    if (sheetRef.current) sheetRef.current.style.transform = "";
    setOpen(false);
  }, []);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    dragState.current = { startY: event.clientY, dy: 0, dragging: true };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState.current.dragging || !sheetRef.current) return;
    const dy = Math.max(0, event.clientY - dragState.current.startY);
    dragState.current.dy = dy;
    sheetRef.current.style.transition = "none";
    sheetRef.current.style.transform = `translateY(${dy}px)`;
  };
  const endDrag = () => {
    if (!dragState.current.dragging || !sheetRef.current) return;
    const { dy } = dragState.current;
    dragState.current.dragging = false;
    sheetRef.current.style.transition = "";
    sheetRef.current.style.transform = "";
    if (dy > 120) setOpen(false);
  };

  const download = useCallback(async () => {
    const node = passRef.current;
    if (!node) return;
    setBusy(true);
    try {
      const { toPng } = await import("html-to-image");
      const dataUrl = await toPng(node, {
        pixelRatio: 2,
        cacheBust: true,
        backgroundColor: "#101014",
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
      setBusy(false);
    }
  }, [reference]);

  const share = useCallback(async () => {
    const payload = { title: `${eventName} — registration ${reference}`, url };
    try {
      if (canShare) {
        await navigator.share(payload);
        return;
      }
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      /* cancelled by the user */
    }
  }, [canShare, eventName, reference, url]);

  // Calendar event built from the same authoritative schedule + venue the page
  // already displays. No schedule → no button (never a placeholder event).
  const schedule = status.schedule;
  const calendarTitle = status.tournamentName ?? status.eventName ?? eventName;
  const calendarReady = Boolean(schedule?.startDate);

  const addToCalendar = useCallback(() => {
    if (!schedule?.startDate) return;
    const ics = buildCalendarEvent({
      uid: `registration-${token}@chessmanager`,
      title: calendarTitle,
      startDate: schedule.startDate,
      endDate: schedule.endDate,
      startTime: schedule.startTime,
      venueName: venue?.name ?? null,
      venueAddress: venue?.address ?? null,
      description: [`Registration ${reference}`, url].join("\n"),
    });
    if (!ics) {
      toast.error("Calendar details are not available for this event.");
      return;
    }
    downloadCalendarEvent(ics, calendarFileName(calendarTitle));
  }, [calendarTitle, reference, schedule, token, url, venue]);

  return (
    <div className="rm-root">
      <div className="rm-scroll">
        <div className="rm-page-head" style={{ textAlign: "center" }}>
          <h1 className="rm-page-title">You&apos;re all set 🎉</h1>
          <p className="rm-page-sub">Your registration for {eventName} is confirmed.</p>
        </div>

        <button type="button" className="rm-pass-preview" onClick={() => setOpen(true)}>
          <span className="rm-pass-thumb">
            <TicketQr
              value={url}
              size={38}
              frameWidth={42}
              className="rm-pass-thumb-qr"
              caption={null}
            />
          </span>
          <span className="rm-pass-mid">
            <span className="rm-pass-eyebrow">Registration pass</span>
            <span className="rm-pass-name">{reference}</span>
            <span className="rm-pass-badge">
              <Check aria-hidden="true" size={11} /> Confirmed
            </span>
          </span>
          <span className="rm-pass-hint">Tap to view</span>
        </button>

        {venue?.name ? (
          <>
            <p className="rm-group-label">Navigate to venue</p>
            <div className="rm-venue-card">
              {mapEmbed && directions ? (
                <a
                  className="rm-map-box"
                  href={directions}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Open ${venue.name} in Google Maps`}
                >
                  <iframe
                    className="rm-map-frame"
                    src={mapEmbed}
                    title={`Map showing ${venue.name}`}
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                  <span className="rm-map-tap" />
                </a>
              ) : null}
              <div className="rm-venue-info">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p className="rm-venue-name">{venue.name}</p>
                  {venue.address ? <p className="rm-venue-addr">{venue.address}</p> : null}
                </div>
                {directions ? (
                  <a
                    className="rm-navigate-btn"
                    href={directions}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Get directions to the venue"
                  >
                    <Navigation aria-hidden="true" size={16} />
                  </a>
                ) : null}
              </div>
            </div>
          </>
        ) : null}

        <div className="rm-action-col">
          {registerAgainHref ? (
            <a className="rm-btn-outline" href={registerAgainHref}>
              <UserPlus aria-hidden="true" size={16} />
              Register another player
            </a>
          ) : null}
          <button
            type="button"
            className="rm-btn-primary rm-btn-inline"
            disabled={busy}
            onClick={() => void download()}
          >
            <Download aria-hidden="true" size={16} />
            {busy ? "Preparing…" : "Download Pass"}
          </button>
          <div className="rm-btn-row">
            <button type="button" className="rm-btn-secondary" onClick={() => window.print()}>
              <Printer aria-hidden="true" size={15} />
              Print
            </button>
            <button type="button" className="rm-btn-secondary" onClick={() => void share()}>
              <Share2 aria-hidden="true" size={15} />
              Share
            </button>
          </div>
        </div>

        <CommunityWhatsapp
          url={communityWhatsappUrl}
          variant="mobile"
          body="Stay connected for event updates, announcements and featured events."
        />

        <p className="rm-confirm-footnote">
          Keep this link — it is the only way to check your status. Contact the organizer if
          anything looks wrong.
        </p>
      </div>

      <div
        className={open ? "rm-sheet-backdrop rm-show" : "rm-sheet-backdrop"}
        onClick={closeSheet}
        aria-hidden="true"
      />
      <div
        ref={sheetRef}
        className={open ? "rm-pass-sheet rm-show" : "rm-pass-sheet"}
        role="dialog"
        aria-modal={open}
        aria-label="Registration pass"
        aria-hidden={!open}
      >
        <div
          className="rm-pass-handle-area"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <span className="rm-pass-handle" />
        </div>
        <div className="rm-pass-sheet-content" ref={passRef}>
          <div className="rm-pass-top-row">
            <div className="rm-pass-org">
              {logoUrl ? (
                <img className="rm-pass-org-icon" src={logoUrl} alt="" />
              ) : (
                <span className="rm-pass-org-icon" />
              )}
              <div>
                <p className="rm-pass-org-eyebrow">REGISTRATION PASS</p>
                <p className="rm-pass-org-name">{brand}</p>
              </div>
            </div>
            <span className="rm-chip-green">
              <Check aria-hidden="true" size={12} /> CONFIRMED
            </span>
          </div>

          <div className="rm-pass-check-wrap">
            <span className="rm-pass-check-circle">
              <Check aria-hidden="true" size={26} />
            </span>
            <p className="rm-pass-h1">Registration Confirmed</p>
            <p className="rm-pass-h1-sub">Your registration has been confirmed successfully.</p>
          </div>

          <div className="rm-pass-grid">
            <div>
              <p className="rm-pass-field-label">Registration ID</p>
              <p className="rm-pass-field-value">{reference}</p>
            </div>
            <div>
              <p className="rm-pass-field-label">Player</p>
              <p className="rm-pass-field-value">{status.playerName ?? "—"}</p>
            </div>
            <div>
              <p className="rm-pass-field-label">Registered</p>
              <p className="rm-pass-field-value">{submitted}</p>
            </div>
            <div>
              <p className="rm-pass-field-label">Payment</p>
              <span className={paid ? "rm-chip-green" : "rm-chip-muted"}>
                {paid ? <Check aria-hidden="true" size={12} /> : null}
                {paymentLabel(status).toUpperCase()}
              </span>
            </div>
            {status.tournamentName ? (
              <div style={{ gridColumn: "1 / -1" }}>
                <p className="rm-pass-field-label">Entry</p>
                <p className="rm-pass-field-value">{status.tournamentName}</p>
              </div>
            ) : null}
          </div>

          <div className="rm-pass-divider" />

          <div className="rm-pass-qr-wrap">
            <TicketQr value={url} size={180} caption={null} />
            <p className="rm-pass-qr-caption">{reference}</p>
          </div>

          <p className="rm-pass-instructions">
            Show this pass at the venue. Scan the QR to open your live registration status.
          </p>
        </div>

        {calendarReady ? (
          <div className="rm-pass-sheet-foot">
            <button type="button" className="rm-pass-cal" onClick={addToCalendar}>
              <CalendarPlus aria-hidden="true" size={15} />
              Add to Calendar
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
