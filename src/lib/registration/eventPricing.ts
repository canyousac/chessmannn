// Presentation-only pricing summary for the public event page.
//
// Pure functions: no I/O, no React. The card beside the hero must never invent
// a single event price when the event has several differently priced
// tournaments — it shows "From <min>" and defers the actual selection to the
// existing Available Tournaments list.

import { formatDirectoryAmount } from "./directory";

export interface EventPricedTournament {
  entry_fee: number;
  currency: string;
}

export interface EventPriceSummary {
  /** e.g. "₹199", "From ₹199", "Free entry", "See tournaments". */
  label: string;
  /** True when several distinct fees exist, so the CTA must open the list. */
  multiple: boolean;
}

export function summarizeEventPricing(
  tournaments: readonly EventPricedTournament[],
): EventPriceSummary | null {
  if (tournaments.length === 0) return null;

  const currencies = new Set(tournaments.map((option) => option.currency));
  const amounts = tournaments.map((option) => option.entry_fee);
  const distinct = new Set(amounts);

  if (currencies.size > 1) {
    return { label: "See tournaments", multiple: true };
  }

  const currency = tournaments[0]!.currency;
  const min = Math.min(...amounts);

  if (distinct.size === 1) {
    return {
      label: min > 0 ? formatDirectoryAmount(min, currency) : "Free entry",
      multiple: false,
    };
  }

  return {
    label: min > 0 ? `From ${formatDirectoryAmount(min, currency)}` : "From free entry",
    multiple: true,
  };
}
