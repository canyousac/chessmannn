// Desktop public registration status screen (/status/{token} on large screens).
//
// A 1:1 port of the approved `apple-registration-status-desktop.html`
// reference: top bar, page head, progress-ring hero, two-column timeline +
// details grid, expandable entry row and the inline refresh row.
//
// Presentation only. Every value comes from the already-resolved
// `PublicRegistrationStatus` payload and the shared timeline derivation used by
// the mobile screen, so both surfaces can never disagree. Refresh re-reads the
// authoritative backend state.

import {
  OrganizerContact,
  type OrganizerContactInfo,
} from "@/components/registration/public/OrganizerContact";
import { useCallback, useEffect, useState } from "react";
import { ChessManagerLogo } from "@/components/brand/ChessManagerLogo";
import { Calendar, ChevronDown, MapPin, RotateCw, Trophy } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CommunityWhatsapp } from "@/components/registration/public/CommunityWhatsapp";
import { participantPaymentStatusLabel } from "@/lib/payment";
import { CONFIRMATION_STATE_LABELS } from "@/lib/registration/confirmation";
import { resolveStatusTimeline, type StatusStep } from "@/lib/registration/statusTimeline";
import type { PublicRegistrationStatus } from "@/services/registration/registrationConfirmation.functions";

const RING_RADIUS = 71;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export interface DesktopStatusProps {
  status: PublicRegistrationStatus;
  /** Re-reads the authoritative status from the backend. */
  onRefresh: () => Promise<void> | void;
  organizerContact?: OrganizerContactInfo | null;
  /**
   * Present only when the entry has a real fee that is still unpaid. `href`
   * reopens the existing public payment step for this registration.
   */
  payAction?: {
    formattedAmount: string;
    href: string;
    pending?: boolean;
    onPay?: () => void;
  } | null;
  /** Rendered above the page head (e.g. the gateway return banner). */
  banner?: React.ReactNode;
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function formatScheduleDate(schedule: PublicRegistrationStatus["schedule"]): string | null {
  if (!schedule?.startDate) return null;
  const start = new Date(`${schedule.startDate}T00:00:00`);
  const label = start.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return schedule.startTime ? `${label} · ${schedule.startTime.slice(0, 5)}` : label;
}

function paymentPill(status: PublicRegistrationStatus, payDue: boolean): string {
  if (status.paymentStatus) {
    return participantPaymentStatusLabel(status.paymentStatus, { method: status.paymentMethod });
  }
  if (payDue) return "Payment required";
  return status.confirmation.paymentRequired ? "Not submitted" : "Not required";
}

function stepDotContent(state: StatusStep["state"]): string {
  if (state === "done") return "✓";
  if (state === "pending") return "•";
  return "–";
}

function dotClass(state: StatusStep["state"]): string {
  if (state === "done") return "rds-dot rds-dot-done";
  if (state === "pending") return "rds-dot rds-dot-pending";
  return "rds-dot rds-dot-skip";
}

function tagClass(state: StatusStep["state"]): string {
  if (state === "done") return "rds-tag rds-tag-done";
  if (state === "pending") return "rds-tag rds-tag-pending";
  return "rds-tag rds-tag-skip";
}

export function DesktopStatus({
  status,
  onRefresh,
  payAction = null,
  banner = null,
  organizerContact = null,
}: DesktopStatusProps) {
  const [spinning, setSpinning] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [checkedAt, setCheckedAt] = useState<number>(() => Date.now());
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const refresh = useCallback(async () => {
    setSpinning(true);
    try {
      await onRefresh();
      setCheckedAt(Date.now());
      setNow(Date.now());
    } finally {
      window.setTimeout(() => setSpinning(false), 600);
    }
  }, [onRefresh]);

  const isEvent = status.tournamentName === null && status.eventName !== null;
  const entryName = status.tournamentName ?? status.eventName;
  const percent = Math.max(0, Math.min(100, Math.round(status.confirmation.readinessScore)));
  const dashoffset = RING_CIRCUMFERENCE * (1 - percent / 100);

  const steps = resolveStatusTimeline({
    status: status.status,
    approvalMode: status.approvalMode,
    paymentRequired: status.confirmation.paymentRequired,
    paymentStatus: status.paymentStatus,
    paymentMethod: status.paymentMethod,
    registrationNumber: status.registrationNumber,
    submittedAtLabel: formatDateTime(status.submittedAt),
    entryNoun: isEvent ? "event" : "tournament",
    paymentAmountLabel: payAction?.formattedAmount ?? null,
  });

  const minutes = Math.floor((now - checkedAt) / 60_000);
  const freshness = minutes < 1 ? "just now" : minutes === 1 ? "1 min ago" : `${minutes} mins ago`;
  const scheduleLabel = formatScheduleDate(status.schedule);

  return (
    <div className="rd-root">
      <div className="rd-topbar">
        <ChessManagerLogo className="h-8 w-auto" />
        <button
          type="button"
          className={spinning ? "rds-refresh-btn rds-spin" : "rds-refresh-btn"}
          onClick={() => void refresh()}
          aria-label="Refresh registration status"
        >
          <RotateCw aria-hidden="true" size={16} />
        </button>
      </div>

      <div className="rd-page">
        {banner ? <div className="rd-banner">{banner}</div> : null}

        <div className="rd-page-head">
          <h1 className="rds-page-title">Registration status</h1>
          <p className="rds-page-caption">
            <span className="rds-live-dot" aria-hidden="true" />
            Updated {freshness}
          </p>
        </div>

        <div className="rds-card rds-hero">
          <div className="rds-ring-wrap">
            <svg width="168" height="168" viewBox="0 0 168 168" aria-hidden="true">
              <circle
                className="rds-ring-track"
                cx="84"
                cy="84"
                r={RING_RADIUS}
                fill="none"
                strokeWidth="12"
              />
              <circle
                className="rds-ring-fill"
                cx="84"
                cy="84"
                r={RING_RADIUS}
                fill="none"
                strokeWidth="12"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={dashoffset}
              />
            </svg>
            <div className="rds-ring-center">
              <p className="rds-ring-pct">{percent}%</p>
              <p className="rds-ring-label">Complete</p>
            </div>
          </div>
          <p className="rds-status-title">{CONFIRMATION_STATE_LABELS[status.confirmation.state]}</p>
          <p className="rds-status-sub">{status.confirmation.nextAction.description}</p>
        </div>

        <div className="rds-grid">
          <div className="rds-card rds-timeline-card">
            <p className="rds-group-label">Status</p>
            <div className="rds-tl-list">
              {steps.map((step, index) => {
                const isLast = index === steps.length - 1;
                const lineDone = step.state !== "pending" && steps[index + 1]?.state !== "pending";
                return (
                  <div className="rds-step" key={step.key}>
                    <div className="rds-marker-col">
                      <span className={dotClass(step.state)}>{stepDotContent(step.state)}</span>
                      {isLast ? null : (
                        <span className={lineDone ? "rds-line rds-line-done" : "rds-line"} />
                      )}
                    </div>
                    <div className={isLast ? "rds-step-body rds-step-last" : "rds-step-body"}>
                      <p
                        className={
                          step.state === "skipped" || step.state === "not_needed"
                            ? "rds-step-title rds-faint"
                            : "rds-step-title"
                        }
                      >
                        {step.title}
                      </p>
                      <p className="rds-step-sub">{step.sub}</p>
                      {step.tag ? <span className={tagClass(step.state)}>{step.tag}</span> : null}
                      {step.key === "payment" && payAction ? (
                        <div className="mt-3 space-y-2">
                          <p className="rds-step-sub">
                            Your registration is submitted. Complete your payment of{" "}
                            {payAction.formattedAmount} to continue.
                          </p>
                          <Button asChild size="sm">
                            <a
                              href={payAction.href}
                              aria-disabled={payAction.pending || undefined}
                              onClick={(e) => {
                                if (!payAction.onPay) return;
                                e.preventDefault();
                                if (!payAction.pending) payAction.onPay();
                              }}
                            >
                              {payAction.pending ? "Opening payment…" : "Complete payment"}
                            </a>
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rds-card rds-details-card">
            <p className="rds-group-label">Details</p>

            {entryName ? (
              <>
                <button
                  type="button"
                  className="rds-row rds-row-btn"
                  onClick={() => setDetailsOpen((open) => !open)}
                  aria-expanded={detailsOpen}
                >
                  <span className="rds-row-label">{isEvent ? "Event" : "Tournament"}</span>
                  <span className={detailsOpen ? "rds-disclose rds-open" : "rds-disclose"}>
                    <ChevronDown aria-hidden="true" size={14} />
                  </span>
                </button>
                <div className={detailsOpen ? "rds-entry-detail rds-open" : "rds-entry-detail"}>
                  <div className="rds-td-row">
                    <span className="rds-td-ic">
                      <Trophy aria-hidden="true" size={14} />
                    </span>
                    <span>
                      <span className="rds-td-main">{entryName}</span>
                      {isEvent && status.eventName ? null : status.eventName ? (
                        <span className="rds-td-sub">{status.eventName}</span>
                      ) : null}
                    </span>
                  </div>
                  {scheduleLabel ? (
                    <div className="rds-td-row">
                      <span className="rds-td-ic">
                        <Calendar aria-hidden="true" size={14} />
                      </span>
                      <span>
                        <span className="rds-td-main">{scheduleLabel}</span>
                      </span>
                    </div>
                  ) : null}
                  {status.venue?.name ? (
                    <div className="rds-td-row">
                      <span className="rds-td-ic">
                        <MapPin aria-hidden="true" size={14} />
                      </span>
                      <span>
                        {status.venue.mapsUrl ? (
                          <a
                            className="rds-td-main rds-td-link"
                            href={status.venue.mapsUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {status.venue.name}
                          </a>
                        ) : (
                          <span className="rds-td-main">{status.venue.name}</span>
                        )}
                        {status.venue.address ? (
                          <span className="rds-td-sub">{status.venue.address}</span>
                        ) : null}
                      </span>
                    </div>
                  ) : null}
                </div>
              </>
            ) : null}

            <div className="rds-row">
              <span className="rds-row-label">Submitted</span>
              <span className="rds-row-value">{formatDateTime(status.submittedAt)}</span>
            </div>
            <div className="rds-row">
              <span className="rds-row-label">Payment</span>
              <span className="rds-row-value">
                <span className="rds-payment-pill">{paymentPill(status, payAction !== null)}</span>
              </span>
            </div>
            <div className="rds-row">
              <span className="rds-row-label">Registration number</span>
              <span
                className={
                  status.registrationNumber ? "rds-row-value" : "rds-row-value rds-value-faint"
                }
              >
                {status.registrationNumber ?? "Not issued yet"}
              </span>
            </div>

            <div className="rds-refresh-row">
              Last checked {freshness} ·{" "}
              <button type="button" className="rds-refresh-link" onClick={() => void refresh()}>
                Refresh
              </button>
            </div>
          </div>
        </div>

        <div className="rd-community">
          <CommunityWhatsapp
            url={status.communityWhatsappUrl}
            body="Stay connected for event updates, announcements and featured events."
          />
        </div>

        <p className="rds-footnote">
          Keep this link — it is the only way to check your status. Contact the organizer if
          anything looks wrong.
        </p>
        <OrganizerContact contact={organizerContact} className="mt-3" />
      </div>
    </div>
  );
}
