import { Link } from "@tanstack/react-router";
import {
  Check,
  ChevronDown,
  Clock,
  Copy,
  Mail,
  MoreHorizontal,
  Phone,
  QrCode,
  Trash2,
  UserMinus,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { StatusBadge } from "@/components/registration/inbox/InboxBadges";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { availableActions, registrationReference } from "@/lib/registration/inbox";
import type { RegistrationDetail } from "@/services/registration/registrationInbox.functions";
import type { ConfirmationStateResult } from "@/services/registration/registrationConfirmation.functions";
import type { PaymentReviewDetail } from "@/services/payment/paymentVerification.functions";
import { reviewActivity } from "./activity";

export function ReviewCopy({ value, label }: { value: string; label: string }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className="review-copy"
      aria-label={label}
      title={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          toast.success("Copied");
        } catch {
          toast.error("Could not copy. Please try again.");
        }
      }}
    >
      <Copy />
    </Button>
  );
}

export function RegistrationReviewView({
  detail,
  confirmation,
  payment,
  pending,
  paymentFirst,
  onAction,
  onConfirm,
  paymentSection,
  answersSection,
}: {
  detail: RegistrationDetail;
  confirmation: ConfirmationStateResult | null;
  payment: PaymentReviewDetail | null;
  pending: boolean;
  paymentFirst: boolean;
  onAction: (to: string, requiresNote: boolean) => void;
  onConfirm: () => void;
  paymentSection: ReactNode;
  answersSection: ReactNode;
}) {
  const [cancelOpen, setCancelOpen] = useState(false);
  const r = detail.registration;
  const reference = registrationReference(r);
  const actions = availableActions(r.status).filter(
    (a) => !(paymentFirst && r.status === "payment_pending" && a.to === "approved"),
  );
  const primary = actions.find((a) =>
    ["approve", "promote", "waitlist", "reopen"].includes(a.reason),
  );
  const confirmReady = confirmation?.confirmation.canConfirm === true;
  const activity = reviewActivity(detail.timeline, payment);
  const enrollmentPending =
    r.tournament_id !== null &&
    r.tournament_player_id === null &&
    !["cancelled", "withdrawn", "rejected"].includes(r.status);
  return (
    <div className="registration-review">
      <header className="review-header">
        <div>
          <div className="review-title">
            <h1>{r.full_name}</h1>
            <StatusBadge status={r.status} paymentStatus={r.payment_status} />
          </div>
          <div className="review-sub">
            <span className="review-reference">
              {reference}
              <ReviewCopy value={reference} label="Copy registration number" />
            </span>
            <span>
              Submitted{" "}
              <time dateTime={r.submitted_at}>{new Date(r.submitted_at).toLocaleString()}</time>
            </span>
          </div>
        </div>
        <div className="review-actions">
          {confirmReady ? (
            <Button className="review-primary" disabled={pending} onClick={onConfirm}>
              <Check className="size-4" />
              Confirm registration
            </Button>
          ) : primary ? (
            <Button
              className="review-primary"
              disabled={pending}
              onClick={() => onAction(primary.to, primary.requiresNote)}
            >
              {primary.label}
            </Button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                className="size-12 rounded-full"
                aria-label="Registration actions"
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              {actions
                .filter((a) => a.to !== "cancelled" && (confirmReady || a !== primary))
                .map((a) => (
                  <DropdownMenuItem
                    key={a.to}
                    disabled={pending}
                    onSelect={() => onAction(a.to, a.requiresNote)}
                  >
                    {a.to === "withdrawn" ? <UserMinus className="size-4" /> : null}
                    {a.label}
                  </DropdownMenuItem>
                ))}
              {r.public_token ? (
                <DropdownMenuItem asChild>
                  <Link
                    to="/status/$token"
                    params={{ token: r.public_token }}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <QrCode className="size-4" />
                    Pass / QR
                  </Link>
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem
                onSelect={async () => {
                  try {
                    await navigator.clipboard.writeText(reference);
                    toast.success("Copied");
                  } catch {
                    toast.error("Could not copy.");
                  }
                }}
              >
                <Copy className="size-4" />
                Copy registration number
              </DropdownMenuItem>
              {actions.some((a) => a.to === "cancelled") ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    disabled={pending}
                    onSelect={() => setCancelOpen(true)}
                  >
                    <Trash2 className="size-4" />
                    Cancel registration
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <div className="review-grid">
        <section className="review-card" aria-label="Player">
          <h2>Player</h2>
          {r.email ? (
            <Contact
              label="Email"
              value={r.email}
              href={`mailto:${r.email}`}
              name={`Email ${r.full_name}`}
            />
          ) : null}
          {r.phone ? (
            <Contact
              label="Phone"
              value={r.phone}
              href={`tel:${r.phone.replace(/[^+\d]/g, "")}`}
              name={`Call ${r.full_name}`}
            />
          ) : null}
          {!r.email && !r.phone ? (
            <p className="text-muted-foreground">No contact details provided.</p>
          ) : null}
          {r.rating !== null || r.federation || detail.club || answersSection ? (
            <details className="review-gateway">
              <summary>
                Additional details
                <ChevronDown />
              </summary>
              <dl className="review-kv">
                {r.rating !== null ? (
                  <div>
                    <dt>Rating</dt>
                    <dd>{r.rating}</dd>
                  </div>
                ) : null}
                {r.federation ? (
                  <div>
                    <dt>Federation</dt>
                    <dd>{r.federation}</dd>
                  </div>
                ) : null}
                {detail.club ? (
                  <div>
                    <dt>Club</dt>
                    <dd>{detail.club}</dd>
                  </div>
                ) : null}
              </dl>
              {answersSection}
            </details>
          ) : null}
        </section>
        <section className="review-card" aria-label="Payment">
          <h2>Payment</h2>
          {paymentSection}
        </section>
        <section className="review-card review-activity" aria-label="Activity">
          <h2>Activity</h2>
          {enrollmentPending ? (
            <div className="review-next">
              <Clock className="size-4" />
              Next: tournament enrollment (pending)
            </div>
          ) : null}
          {activity.length ? (
            <ol className="review-timeline">
              {activity.map((item) => (
                <li key={item.id}>
                  <span className="review-dot" aria-hidden />
                  <div>
                    <b>{item.label}</b>
                    {item.detail ? <small>{item.detail}</small> : null}
                    <time dateTime={item.at}>{new Date(item.at).toLocaleString()}</time>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-muted-foreground">No history recorded yet.</p>
          )}
        </section>
      </div>
      <ConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel registration?"
        description="This cancels the participant’s registration and cannot be undone."
        confirmLabel="Cancel registration"
        cancelLabel="Keep registration"
        tone="destructive"
        busy={pending}
        onConfirm={() => onAction("cancelled", false)}
      />
    </div>
  );
}

function Contact({
  label,
  value,
  href,
  name,
}: {
  label: string;
  value: string;
  href: string;
  name: string;
}) {
  const Icon = label === "Email" ? Mail : Phone;
  return (
    <div className="review-contact">
      <span className="review-icon">
        <Icon />
      </span>
      <div className="review-contact-value">
        <small>{label}</small>
        {value}
      </div>
      <div className="review-contact-actions">
        <Button asChild variant="ghost" size="icon" className="review-copy">
          <a href={href} aria-label={name} title={name}>
            <Icon />
          </a>
        </Button>
        <ReviewCopy value={value} label={label === "Email" ? "Copy email" : "Copy phone number"} />
      </div>
    </div>
  );
}
