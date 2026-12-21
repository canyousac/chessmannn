// Payments dashboard — the daily collections trend.
//
// One hatched column per calendar day, collected (blue) beside refunded
// (orange). Hover or keyboard focus shows a tooltip; gap days render as empty
// columns so quiet periods stay visible.

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { formatPaymentAmount } from "@/lib/payment";
import type { DashboardTrendPoint } from "@/lib/payment/dashboard";

function dayLabel(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

export interface PaymentTrendChartProps {
  trend: readonly DashboardTrendPoint[];
  currency: string;
}

export function PaymentTrendChart({ trend, currency }: PaymentTrendChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const max = trend.reduce((best, point) => Math.max(best, point.collected, point.refunded), 0);
  const magnitude = 10 ** Math.floor(Math.log10(max || 1));
  const scale = max === 0 ? 1 : Math.ceil(max / magnitude) * magnitude;
  const active = activeIndex === null ? null : trend[activeIndex];
  const axisLabel = (amount: number) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      notation: "compact",
      minimumFractionDigits: 0,
      maximumFractionDigits: 1,
    }).format(amount);

  // Label the first day, roughly every fifth day, and the last day.
  const labelIndices = Array.from(
    new Set(
      Array.from({ length: Math.min(7, trend.length) }, (_, i) =>
        Math.round((i * (trend.length - 1)) / Math.max(1, Math.min(7, trend.length) - 1)),
      ),
    ),
  );

  return (
    <section className="pp-card">
      <div className="pp-chd">
        <h2 className="pp-ct">Payment trend</h2>
        <div className="pp-lg">
          <span>
            <i aria-hidden="true" style={{ background: "var(--pp-blue)" }} />
            Collected
          </span>
          <span>
            <i aria-hidden="true" style={{ background: "var(--pp-or)" }} />
            Refunded
          </span>
        </div>
      </div>

      <div className="pp-chart">
        <div className="pp-ya" aria-hidden="true">
          <span>{max === 0 ? "0" : axisLabel(scale)}</span>
          <span>{max === 0 ? "" : axisLabel((scale * 3) / 4)}</span>
          <span>{max === 0 ? "" : axisLabel(scale / 2)}</span>
          <span>{max === 0 ? "" : axisLabel(scale / 4)}</span>
          <span>{axisLabel(0)}</span>
        </div>

        <div
          className="pp-plot"
          role="img"
          aria-label="Daily collected and refunded amounts for the selected period"
        >
          {active && activeIndex !== null ? (
            <div
              role="status"
              className="pp-tip"
              style={{
                left: `clamp(100px, ${((activeIndex + 0.5) / trend.length) * 100}%, calc(100% - 100px))`,
                transform: "translateX(-50%)",
                top: "4px",
              }}
            >
              <b>{dayLabel(active.date)}</b>
              <i style={{ background: "var(--pp-blue)" }} />
              Collected {formatPaymentAmount(active.collected, currency)}
              <br />
              <i style={{ background: "var(--pp-or)" }} />
              Refunded {formatPaymentAmount(active.refunded, currency)}
            </div>
          ) : null}

          {trend.map((point, index) => (
            <Button
              variant="ghost"
              key={point.date}
              type="button"
              tabIndex={0}
              className="pp-col"
              aria-label={`${dayLabel(point.date)}: collected ${formatPaymentAmount(
                point.collected,
                currency,
              )}, refunded ${formatPaymentAmount(point.refunded, currency)}`}
              onMouseEnter={() => setActiveIndex(index)}
              onMouseLeave={() => setActiveIndex((current) => (current === index ? null : current))}
              onFocus={() => setActiveIndex(index)}
              onBlur={() => setActiveIndex((current) => (current === index ? null : current))}
            >
              <i
                className="pp-bar c"
                style={{
                  height: `${(point.collected / scale) * 100}%`,
                  ["--k" as string]: index,
                }}
              />
              <i
                className="pp-bar r"
                style={{
                  height: `${(point.refunded / scale) * 100}%`,
                  ["--k" as string]: index,
                }}
              />
            </Button>
          ))}
        </div>

        <div className="pp-xl" aria-hidden="true">
          {labelIndices.map((index) => (
            <span key={index}>{trend[index] ? dayLabel(trend[index].date) : ""}</span>
          ))}
        </div>
      </div>
    </section>
  );
}
