// Mobile public registration status screen (/status/:token on phones).
//
// A 1:1 port of the approved `apple-registration-status-mobile-v2.html`
// reference: progress ring, workflow timeline, expandable Details group and the
// inline refresh row. Presentation only — every value arrives from the already
// resolved `PublicRegistrationStatus` payload, and refresh re-reads the backend.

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

const RING_RADIUS = 54;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export interface MobileStatusProps {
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
  if (state === "done") return "rms-dot rms-dot-done";
  if (state === "pending") return "rms-dot rms-dot-pending";
  return "rms-dot rms-dot-skip";
}

function tagClass(state: StatusStep["state"]): string {
  if (state === "done") return "rms-tag rms-tag-done";
  if (state === "pending") return "rms-tag rms-tag-pending";
  return "rms-tag rms-tag-skip";
}

export function MobileStatus({
  status,
  onRefresh,
  payAction = null,
  organizerContact = null,
}: MobileStatusProps) {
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
    <div className="rm-root">
      <div className="rm-scroll">
        <div className="rm-topbar">
          <ChessManagerLogo className="h-8 w-auto" />
          <button
            type="button"
            className={spinning ? "rms-refresh-btn rms-spin" : "rms-refresh-btn"}
            onClick={() => void refresh()}
            aria-label="Refresh registration status"
          >
            <RotateCw aria-hidden="true" size={15} />
          </button>
        </div>

        <div className="rm-page-head">
          <h1 className="rms-page-title">Registration status</h1>
          <p className="rms-page-caption">
            <span className="rms-live-dot" aria-hidden="true" />
            Updated {freshness}
          </p>
        </div>

        <div className="rms-card rms-hero">
          <div className="rms-ring-wrap">
            <svg width="128" height="128" viewBox="0 0 128 128" aria-hidden="true">
              <circle
                className="rms-ring-track"
                cx="64"
                cy="64"
                r={RING_RADIUS}
                fill="none"
                strokeWidth="10"
              />
              <circle
                className="rms-ring-fill"
                cx="64"
                cy="64"
                r={RING_RADIUS}
                fill="none"
                strokeWidth="10"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={dashoffset}
              />
            </svg>
            <div className="rms-ring-center">
              <p className="rms-ring-pct">{percent}%</p>
              <p className="rms-ring-label">Complete</p>
            </div>
          </div>
          <p className="rms-status-title">{CONFIRMATION_STATE_LABELS[status.confirmation.state]}</p>
          <p className="rms-status-sub">{status.confirmation.nextAction.description}</p>
        </div>

        <div className="rms-card rms-timeline">
          <p className="rms-group-label">Status</p>
          {steps.map((step, index) => {
            const isLast = index === steps.length - 1;
            const lineDone = step.state !== "pending" && steps[index + 1]?.state !== "pending";
            return (
              <div className="rms-step" key={step.key}>
                <div className="rms-marker-col">
                  <span className={dotClass(step.state)}>{stepDotContent(step.state)}</span>
                  {isLast ? null : (
                    <span className={lineDone ? "rms-line rms-line-done" : "rms-line"} />
                  )}
                </div>
                <div className={isLast ? "rms-step-body rms-step-last" : "rms-step-body"}>
                  <p
                    className={
                      step.state === "skipped" || step.state === "not_needed"
                        ? "rms-step-title rms-faint"
                        : "rms-step-title"
                    }
                  >
                    {step.title}
                  </p>
                  <p className="rms-step-sub">{step.sub}</p>
                  {step.tag ? <span className={tagClass(step.state)}>{step.tag}</span> : null}
                  {step.key === "payment" && payAction ? (
                    <div className="mt-3 space-y-2">
                      <p className="rms-step-sub">
                        Your registration is submitted. Complete your payment of{" "}
                        {payAction.formattedAmount} to continue.
                      </p>
                      <Button asChild size="sm" className="w-full">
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

        <div className="rms-card rms-details">
          <div className="rms-details-head">
            <p className="rms-group-label rms-group-label-flush">Details</p>
          </div>

          {entryName ? (
            <>
              <button
                type="button"
                className="rms-row rms-row-btn"
                onClick={() => setDetailsOpen((open) => !open)}
                aria-expanded={detailsOpen}
              >
                <span className="rms-row-label">{isEvent ? "Event" : "Tournament"}</span>
                <span className={detailsOpen ? "rms-disclose rms-open" : "rms-disclose"}>
                  <ChevronDown aria-hidden="true" size={14} />
                </span>
              </button>
              <div className={detailsOpen ? "rms-entry-detail rms-open" : "rms-entry-detail"}>
                <div className="rms-td-row">
                  <span className="rms-td-ic">
                    <Trophy aria-hidden="true" size={14} />
                  </span>
                  <span>
                    <span className="rms-td-main">{entryName}</span>
                    {isEvent && status.eventName ? null : status.eventName ? (
                      <span className="rms-td-sub">{status.eventName}</span>
                    ) : null}
                  </span>
                </div>
                {scheduleLabel ? (
                  <div className="rms-td-row">
                    <span className="rms-td-ic">
                      <Calendar aria-hidden="true" size={14} />
                    </span>
                    <span>
                      <span className="rms-td-main">{scheduleLabel}</span>
                    </span>
                  </div>
                ) : null}
                {status.venue?.name ? (
                  <div className="rms-td-row">
                    <span className="rms-td-ic">
                      <MapPin aria-hidden="true" size={14} />
                    </span>
                    <span>
                      <span className="rms-td-main">{status.venue.name}</span>
                      {status.venue.address ? (
                        <span className="rms-td-sub">{status.venue.address}</span>
                      ) : null}
                    </span>
                  </div>
                ) : null}
              </div>
            </>
          ) : null}

          <div className="rms-row">
            <span className="rms-row-label">Submitted</span>
            <span className="rms-row-value">{formatDateTime(status.submittedAt)}</span>
          </div>
          <div className="rms-row">
            <span className="rms-row-label">Payment</span>
            <span className="rms-row-value">
              <span className="rms-payment-pill">{paymentPill(status, payAction !== null)}</span>
            </span>
          </div>
          <div className="rms-row">
            <span className="rms-row-label">Registration number</span>
            <span
              className={
                status.registrationNumber ? "rms-row-value" : "rms-row-value rms-value-faint"
              }
            >
              {status.registrationNumber ?? "Not issued yet"}
            </span>
          </div>

          <div className="rms-refresh-row">
            Last checked {freshness} ·{" "}
            <button type="button" className="rms-refresh-link" onClick={() => void refresh()}>
              Refresh
            </button>
          </div>
        </div>

        <CommunityWhatsapp
          url={status.communityWhatsappUrl}
          variant="mobile"
          body="Stay connected for event updates, announcements and featured events."
        />

        <p className="rms-footnote">
          Keep this link — it is the only way to check your status. Contact the organizer if
          anything looks wrong.
        </p>
        <OrganizerContact contact={organizerContact} className="mt-3" />
      </div>
    </div>
  );
}
