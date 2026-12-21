// Payments dashboard — the latest refunds.
//
// Read-only. Full refund management stays in the tournament payment inbox;
// this card only shows what moved most recently in the window.

import { ArrowCounterClockwise } from "@phosphor-icons/react";

import { formatPaymentAmount } from "@/lib/payment";
import type { DashboardRecentRefund } from "@/services/payment/paymentDashboard.functions";

const STATUS_LABEL: Record<string, string> = {
  requested: "Requested",
  processing: "Processing",
  succeeded: "Refunded",
  failed: "Failed",
  cancelled: "Cancelled",
};

export interface RecentRefundsProps {
  refunds: readonly DashboardRecentRefund[];
  currency: string;
}

export function RecentRefunds({ refunds, currency }: RecentRefundsProps) {
  return (
    <section className="pp-card pp-h6">
      <div className="pp-chd">
        <h2 className="pp-ct" style={{ fontSize: "24px" }}>
          Recent refunds
        </h2>
      </div>

      <ul className="pp-rf">
        {refunds.map((refund) => (
          <li key={refund.id}>
            <span className="pp-ico r">
              <ArrowCounterClockwise aria-hidden="true" className="pp-i" />
            </span>
            <div className="t">
              <b>{refund.playerName}</b>
              <small>{refund.tournamentName ?? "—"}</small>
            </div>
            <div className="am">
              {formatPaymentAmount(refund.amount, refund.currency)}
              <small>
                {new Date(refund.createdAt).toLocaleDateString("en-IN", {
                  day: "numeric",
                  month: "short",
                })}
                {" · "}
                {STATUS_LABEL[refund.status] ?? refund.status}
              </small>
            </div>
          </li>
        ))}
        {refunds.length === 0 ? (
          <li style={{ justifyContent: "center", color: "var(--pp-mute)", padding: "24px 8px" }}>
            No refunds in this period.
          </li>
        ) : null}
      </ul>

      <p className="pp-rnote">Refunds are issued from a tournament's payment inbox.</p>
    </section>
  );
}
