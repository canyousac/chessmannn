// Payments dashboard — the four KPI cards.
//
// Values count up once on load (skipped entirely under
// prefers-reduced-motion) and each card shows the change against the previous
// window. A previous window of zero renders "New", never a fake percentage.

import { useEffect, useRef, useState } from "react";
import { ArrowUp, FileText, TrendUp, Users, ArrowCounterClockwise } from "@phosphor-icons/react";

import { formatPaymentAmount } from "@/lib/payment";
import { percentChange, type DashboardTotals } from "@/lib/payment/dashboard";

function useCountUp(value: number): number {
  const [display, setDisplay] = useState(value);
  const previous = useRef(value);
  useEffect(() => {
    if (previous.current === value) return;
    const from = previous.current;
    previous.current = value;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setDisplay(value);
      return;
    }
    const startedAt = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / 900);
      setDisplay(from + (value - from) * (1 - Math.pow(1 - progress, 3)));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return display;
}

function DeltaPill({ current, previous }: { current: number; previous: number }) {
  const delta = percentChange(current, previous);
  if (delta === null) {
    return <span className="pp-tp flat">New</span>;
  }
  if (delta === 0) {
    return <span className="pp-tp flat">No change</span>;
  }
  const up = delta > 0;
  return (
    <span className={`pp-tp${up ? "" : " bad"}`}>
      <ArrowUp aria-hidden="true" className="pp-i" weight="bold" />
      {Math.abs(delta)}%
    </span>
  );
}

interface KpiCardProps {
  icon: React.ReactNode;
  iconClass?: string;
  label: string;
  value: number;
  previous: number;
  currency: string;
  money: boolean;
  dark?: boolean;
  days: number;
}

function KpiCard({
  icon,
  iconClass,
  label,
  value,
  previous,
  currency,
  money,
  dark,
  days,
}: KpiCardProps) {
  const display = useCountUp(value);
  return (
    <div className={`pp-kp${dark ? " dark" : ""}`}>
      <div className="pp-kt">
        <span className={`pp-ico${iconClass ? ` ${iconClass}` : ""}`}>{icon}</span>
        {label}
      </div>
      <div className="pp-kv">
        {money
          ? formatPaymentAmount(Math.round(display), currency)
          : Math.round(display).toLocaleString("en-IN")}
      </div>
      <div className="pp-kd">
        <DeltaPill current={value} previous={previous} />
        <small>vs previous {days} days</small>
      </div>
    </div>
  );
}

export interface PaymentKpisProps {
  totals: DashboardTotals;
  previous: DashboardTotals;
  currency: string;
  days: number;
}

export function PaymentKpis({ totals, previous, currency, days }: PaymentKpisProps) {
  return (
    <section className="pp-kpis" aria-label="Summary">
      <KpiCard
        dark
        icon={<TrendUp aria-hidden="true" className="pp-i" />}
        label="Total collected"
        value={totals.collected}
        previous={previous.collected}
        currency={currency}
        days={days}
        money
      />
      <KpiCard
        icon={<Users aria-hidden="true" className="pp-i" />}
        iconClass="b"
        label="Successful payments"
        value={totals.paidCount}
        previous={previous.paidCount}
        currency={currency}
        days={days}
        money={false}
      />
      <KpiCard
        icon={<ArrowCounterClockwise aria-hidden="true" className="pp-i" />}
        iconClass="r"
        label="Total refunded"
        value={totals.refunded}
        previous={previous.refunded}
        currency={currency}
        days={days}
        money
      />
      <KpiCard
        icon={<FileText aria-hidden="true" className="pp-i" />}
        label="Net amount"
        value={totals.net}
        previous={previous.net}
        currency={currency}
        days={days}
        money
      />
    </section>
  );
}
