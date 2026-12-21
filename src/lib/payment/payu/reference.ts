// Resolves every verified PayU transaction (mihpayid) under ONE merchant
// reference (txnid) into a single outcome. Pure; server-side callers only.
//
// Rules:
//   * Any verified success with the locked amount -> paid (the first one).
//     Further distinct successes are returned for refund review; they must be
//     applied as separate events so the database flags duplicate_capture.
//   * Otherwise any pending/unknown transaction, or any amount mismatch,
//     keeps the reference pending (never failed on incomplete evidence).
//   * Only when every known transaction is a final failure -> failed.
//   * No verified transactions at all -> pending.

import {
  classifyPayuStatus,
  payuAmountsEqual,
  type PayuOutcome,
  type PayuTxnState,
} from "./response";
import type { PayuVerifiedTxn } from "./response";

export interface PayuClassifiedTxn extends PayuVerifiedTxn {
  state: PayuTxnState;
}

export interface PayuReferenceResolution {
  outcome: PayuOutcome;
  /** Transaction whose result is applied to the payment. */
  primary: PayuClassifiedTxn | null;
  /** Additional verified successes: refund review, never a second confirmation. */
  extraSuccesses: PayuClassifiedTxn[];
  /** Transactions whose amount differs from the locked attempt amount. */
  amountMismatches: PayuClassifiedTxn[];
  transactions: PayuClassifiedTxn[];
}

export function classifyPayuTxn(t: PayuVerifiedTxn): PayuClassifiedTxn {
  return { ...t, state: classifyPayuStatus(t.status, t.unmappedstatus) };
}

export function resolvePayuReference(
  records: readonly PayuVerifiedTxn[],
  expectedAmount: string | number,
): PayuReferenceResolution {
  // De-duplicate by mihpayid, keeping the first (input order = evidence order).
  const seen = new Set<string>();
  const txns: PayuClassifiedTxn[] = [];
  for (const r of records) {
    const key = r.mihpayid ?? `nomih:${txns.length}`;
    if (seen.has(key)) continue;
    seen.add(key);
    txns.push(classifyPayuTxn(r));
  }

  const amountMismatches = txns.filter((t) => !payuAmountsEqual(t.amount, expectedAmount));
  const valid = txns.filter((t) => payuAmountsEqual(t.amount, expectedAmount));
  const successes = valid.filter((t) => t.state === "success");

  if (successes.length > 0) {
    return {
      outcome: "paid",
      primary: successes[0],
      extraSuccesses: successes.slice(1),
      amountMismatches,
      transactions: txns,
    };
  }
  const open = valid.filter((t) => t.state === "pending" || t.state === "unknown");
  if (open.length > 0 || amountMismatches.length > 0 || valid.length === 0) {
    return {
      outcome: "pending",
      primary: open[0] ?? null,
      extraSuccesses: [],
      amountMismatches,
      transactions: txns,
    };
  }
  return {
    outcome: "failed",
    primary: valid[valid.length - 1],
    extraSuccesses: [],
    amountMismatches,
    transactions: txns,
  };
}
