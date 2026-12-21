// Payments dashboard — collected money by payment method (donut + legend).
//
// Pure SVG: hover or focus highlights one slice and its legend row. Colors
// cycle through the semantic chart tokens so dark mode stays correct.

import { useState } from "react";

import { formatPaymentAmount } from "@/lib/payment";
import type { MethodSlice } from "@/lib/payment/dashboard";

const SLICE_TOKENS = [
  "var(--pp-blue)",
  "var(--pp-violet)",
  "var(--pp-ok)",
  "var(--pp-wallet)",
  "var(--chart-5)",
] as const;

const RADIUS = 15.9155;

export interface PaymentMethodsDonutProps {
  methods: readonly MethodSlice[];
  total: number;
  currency: string;
}

export function PaymentMethodsDonut({ methods, total, currency }: PaymentMethodsDonutProps) {
  const [active, setActive] = useState<number | null>(null);

  let offset = 0;
  const slices = methods.map((method, index) => {
    const share = method.share * 100;
    const arc = methods.length === 1 ? 100 : Math.max(share - Math.min(0.8, share / 2), 0);
    const slice = {
      method,
      index,
      color: SLICE_TOKENS[index % SLICE_TOKENS.length] ?? SLICE_TOKENS[0],
      dashArray: `${arc} ${100 - arc}`,
      dashOffset: -offset,
    };
    offset += share;
    return slice;
  });

  return (
    <section className="pp-card" style={{ height: "100%" }}>
      <div className="pp-chd">
        <h2 className="pp-ct">Payment methods</h2>
      </div>

      <div className="pp-dn">
        <div className="pp-donut">
          <svg viewBox="0 0 42 42" role="img" aria-label="Collected amount by payment method">
            <circle className="bg" cx="21" cy="21" r={RADIUS} />
            {slices.map((slice) => (
              <circle
                key={slice.method.key}
                className="sg"
                cx="21"
                cy="21"
                r={RADIUS}
                pathLength={100}
                stroke={slice.color}
                strokeWidth={active === slice.index ? 6.4 : 5.2}
                strokeDasharray={slice.dashArray}
                strokeDashoffset={slice.dashOffset}
                opacity={active === null || active === slice.index ? 1 : 0.3}
                onMouseEnter={() => setActive(slice.index)}
                onMouseLeave={() => setActive(null)}
              />
            ))}
          </svg>
          <div className="pp-mid">
            <b>{formatPaymentAmount(total, currency)}</b>
            <small>Total collected</small>
          </div>
        </div>

        <ul className="pp-ml">
          {slices.map((slice) => (
            <li
              key={slice.method.key}
              className={active === slice.index ? "on" : undefined}
              onMouseEnter={() => setActive(slice.index)}
              onMouseLeave={() => setActive(null)}
            >
              <i aria-hidden="true" style={{ background: slice.color }} />
              <span>{slice.method.label}</span>
              <span className="p">{Math.round(slice.method.share * 100)}%</span>
              <span className="a">{formatPaymentAmount(slice.method.amount, currency)}</span>
            </li>
          ))}
          {slices.length === 0 ? (
            <li style={{ display: "block", textAlign: "center", color: "var(--pp-mute)" }}>
              No collected payments in this period.
            </li>
          ) : null}
        </ul>
      </div>
    </section>
  );
}
