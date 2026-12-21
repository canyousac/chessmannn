// Payments dashboard — collected totals per tournament, with an event roll-up.
//
// The Tournaments/Events toggle switches between the per-tournament rows and
// the per-event aggregation the server already computed; nothing is regrouped
// in the browser.

import { useState } from "react";
import { Trophy } from "@phosphor-icons/react";

import { formatPaymentAmount } from "@/lib/payment";
import type {
  DashboardEventTotal,
  DashboardTournamentTotal,
} from "@/services/payment/paymentDashboard.functions";

export interface PaymentsByTournamentProps {
  tournaments: readonly DashboardTournamentTotal[];
  events: readonly DashboardEventTotal[];
  currency: string;
}

function refundLabel(count: number): string {
  return count === 1 ? "1 refund" : `${count} refunds`;
}

export function PaymentsByTournament({ tournaments, events, currency }: PaymentsByTournamentProps) {
  const [mode, setMode] = useState<"tournaments" | "events">("events");

  const rows =
    mode === "tournaments"
      ? tournaments.map((row) => ({
          key: row.id,
          name: row.name,
          amount: row.amount,
          count: row.count,
          refunds: row.refunds,
        }))
      : events.map((row) => ({
          key: row.id,
          name: row.name,
          amount: row.amount,
          count: row.count,
          refunds: row.refunds,
        }));
  const max = rows.reduce((best, row) => Math.max(best, row.amount), 0);

  return (
    <section className="pp-card pp-h6">
      <div className="pp-chd">
        <h2 className="pp-ct" style={{ fontSize: "24px" }}>
          By event / tournament
        </h2>
        <div className="pp-seg" role="group" aria-label="Group collected totals">
          <button type="button" aria-pressed={mode === "events"} onClick={() => setMode("events")}>
            Events
          </button>
          <button
            type="button"
            aria-pressed={mode === "tournaments"}
            onClick={() => setMode("tournaments")}
          >
            Standalone tournaments
          </button>
        </div>
      </div>

      <ul className="pp-bt">
        {rows.map((row) => (
          <li key={row.key}>
            <span className="pp-ico">
              <Trophy aria-hidden="true" className="pp-i" />
            </span>
            <b className="nm">{row.name}</b>
            <span className="am">{formatPaymentAmount(row.amount, currency)}</span>
            <small className="sm">
              {row.count} {row.count === 1 ? "payment" : "payments"} · {refundLabel(row.refunds)}
            </small>
            <span className="pb">
              <i style={{ width: `${max === 0 ? 0 : Math.max((row.amount / max) * 100, 2)}%` }} />
            </span>
          </li>
        ))}
        {rows.length === 0 ? (
          <li style={{ display: "block", textAlign: "center", color: "var(--pp-mute)" }}>
            No collected payments in this period.
          </li>
        ) : null}
      </ul>
    </section>
  );
}
