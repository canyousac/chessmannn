import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  CalendarPlus,
  Check,
  Download,
  Navigation,
  Printer,
  Share2,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";

import { CommunityWhatsapp } from "@/components/registration/public/CommunityWhatsapp";
import { TicketQr } from "@/components/ticket";
import { Button } from "@/components/ui/button";
import { participantPaymentStatusLabel } from "@/lib/payment";
import { registerAnotherPlayerPath } from "@/lib/registration/public-link";
import {
  buildCalendarEvent,
  calendarFileName,
  downloadCalendarEvent,
} from "@/lib/registration/calendarEvent";
import { venueDirectionsUrl, venueMapEmbedUrl } from "@/lib/registration/publicLandingTarget";
import type { PublicRegistrationStatus } from "@/services/registration/registrationConfirmation.functions";

interface DesktopConfirmationProps {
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

export function DesktopConfirmation({
  status,
  token,
  registerAgainHref: registerAgainHrefProp = null,
  banner,
}: DesktopConfirmationProps) {
  const passRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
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

  const goBack = () => {
    if (window.history.length > 1) window.history.back();
    else window.location.assign("/");
  };

  return (
    <main className="rdc-root">
      <nav className="rdc-topbar no-print" aria-label="Confirmation navigation">
        <Button type="button" variant="ghost" className="rdc-back" onClick={goBack}>
          <ArrowLeft aria-hidden="true" size={16} />
          Back to Events
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="rdc-share-top"
          onClick={() => void share()}
          aria-label="Share registration"
        >
          <Share2 aria-hidden="true" size={16} />
        </Button>
      </nav>

      <div className="rdc-page">
        {banner ? <div className="rdc-banner no-print">{banner}</div> : null}
        <header className="rdc-page-head">
          <h1 className="rdc-page-title">You&apos;re all set 🎉</h1>
          <p className="rdc-page-sub">Your registration for {registrationName} is confirmed.</p>
        </header>

        <div className="rdc-grid">
          <section className="rdc-main-col" aria-label="Registration pass">
            <div ref={passRef} className="rdc-pass-card">
              <div className="rdc-pass-top-row">
                <div className="rdc-pass-org">
                  {status.organization?.logoUrl ? (
                    <img className="rdc-pass-org-icon" src={status.organization.logoUrl} alt="" />
                  ) : (
                    <span className="rdc-pass-org-icon rdc-pass-monogram" aria-hidden="true">
                      {organizer.trim().charAt(0).toUpperCase() || "O"}
                    </span>
                  )}
                  <div className="rdc-pass-org-copy">
                    <p className="rdc-pass-org-eyebrow">{passType}</p>
                    <p className="rdc-pass-org-name">{organizer}</p>
                  </div>
                </div>
                <span className="rdc-confirmed-chip">
                  <Check aria-hidden="true" size={13} /> Confirmed
                </span>
              </div>

              <div className="rdc-pass-body-grid">
                <div>
                  <div className="rdc-pass-check-wrap">
                    <span className="rdc-pass-check-circle">
                      <Check aria-hidden="true" size={26} />
                    </span>
                    <h2 className="rdc-pass-title">Registration Confirmed</h2>
                    <p className="rdc-pass-sub">
                      Your registration has been confirmed successfully.
                    </p>
                  </div>
                  <dl className="rdc-pass-fieldgrid">
                    <div>
                      <dt>Registration ID</dt>
                      <dd>{reference}</dd>
                    </div>
                    <div>
                      <dt>Player</dt>
                      <dd>{status.playerName ?? "—"}</dd>
                    </div>
                    <div>
                      <dt>Registered</dt>
                      <dd>{submitted}</dd>
                    </div>
                    <div>
                      <dt>Payment</dt>
                      <dd>
                        <span className={paid ? "rdc-payment rdc-payment-ok" : "rdc-payment"}>
                          {paid ? <Check aria-hidden="true" size={12} /> : null}
                          {payment}
                        </span>
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="rdc-pass-qr-wrap">
                  <TicketQr value={url} size={140} caption={null} className="rdc-pass-qr" />
                  <p className="rdc-pass-qr-caption">{reference}</p>
                  {calendarReady ? (
                    <button type="button" className="rdc-pass-cal no-print" onClick={addToCalendar}>
                      <CalendarPlus aria-hidden="true" size={14} />
                      Add to Calendar
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="rdc-pass-divider" />
              <p className="rdc-pass-instructions">
                Show this pass at the venue. Scan the QR to open your live registration status.
              </p>
              <Button
                type="button"
                className="rdc-download no-print"
                disabled={busy}
                onClick={() => void download()}
              >
                <Download aria-hidden="true" size={17} />
                {busy ? "Preparing…" : "Download Pass"}
              </Button>
            </div>
          </section>

          <aside className="rdc-side-col no-print">
            {status.venue?.name ? (
              <section className="rdc-card rdc-venue-card">
                <p className="rdc-card-label">Navigate to venue</p>
                {mapEmbed ? (
                  <div className="rdc-map-box">
                    <iframe
                      src={mapEmbed}
                      title={`Map showing ${status.venue.name}`}
                      loading="lazy"
                      referrerPolicy="no-referrer-when-downgrade"
                    />
                    {directions ? (
                      <a
                        href={directions}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open ${status.venue.name} in Google Maps`}
                      />
                    ) : null}
                  </div>
                ) : null}
                <div className="rdc-venue-info">
                  <div className="rdc-venue-text">
                    <p className="rdc-venue-name">{status.venue.name}</p>
                    {status.venue.address ? (
                      <p className="rdc-venue-address">{status.venue.address}</p>
                    ) : null}
                  </div>
                  {directions ? (
                    <Button asChild type="button" size="icon" className="rdc-navigate">
                      <a
                        href={directions}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="Get directions to the venue"
                      >
                        <Navigation aria-hidden="true" size={16} />
                      </a>
                    </Button>
                  ) : null}
                </div>
              </section>
            ) : null}

            <section className="rdc-card rdc-actions">
              {registerAgainHref ? (
                <Button asChild variant="outline" className="rdc-register">
                  <a href={registerAgainHref}>
                    <UserPlus aria-hidden="true" size={16} />
                    Register another player
                  </a>
                </Button>
              ) : null}
              <div className="rdc-action-row">
                <Button
                  type="button"
                  variant="secondary"
                  className="rdc-secondary"
                  onClick={() => window.print()}
                >
                  <Printer aria-hidden="true" size={15} /> Print
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="rdc-secondary"
                  onClick={() => void share()}
                >
                  <Share2 aria-hidden="true" size={15} /> Share
                </Button>
              </div>
            </section>

            <CommunityWhatsapp
              url={status.communityWhatsappUrl}
              body="Stay connected for event updates, announcements and featured events."
              className="rdc-community"
            />

            <p className="rdc-footnote">
              Keep this link — it is the only way to check your status. Contact the organizer if
              anything looks wrong.
            </p>
          </aside>
        </div>
      </div>
    </main>
  );
}
