// Phase 3.2 — pure helpers for the public QR payment experience (ADR-0028 §8).
//
// Pure TypeScript: no React, no Supabase. The public payment page, the proof
// uploader and the anonymous server function all consume these helpers so the
// deep link, the copy payloads, the zoom clamp and the upload rate limit are
// defined exactly once.

import { formatPaymentAmount } from "./settings";
import type { PaymentStatus } from "./types";

/** Zoom bounds for the QR viewer. */
export const QR_MIN_ZOOM = 1;
export const QR_MAX_ZOOM = 4;
export const QR_ZOOM_STEP = 0.25;

export function clampQrZoom(value: number): number {
  if (!Number.isFinite(value)) return QR_MIN_ZOOM;
  return Math.min(QR_MAX_ZOOM, Math.max(QR_MIN_ZOOM, Math.round(value * 100) / 100));
}

/** Plain, paste-ready amount ("500.00") — never the formatted currency string. */
export function copyableAmount(amount: number): string {
  if (!Number.isFinite(amount) || amount < 0) return "0.00";
  return amount.toFixed(2);
}

export interface UpiDeepLinkInput {
  upiId: string | null;
  payeeName: string | null;
  amount: number;
  currency: string;
  reference?: string | null;
}

/**
 * Builds a `upi://pay` intent link. Returns null when there is no UPI ID, so
 * callers can fall back to the QR image alone.
 */
export function buildUpiDeepLink(input: UpiDeepLinkInput): string | null {
  const upiId = (input.upiId ?? "").trim();
  if (upiId === "") return null;
  const params = new URLSearchParams();
  params.set("pa", upiId);
  if (input.payeeName && input.payeeName.trim() !== "") params.set("pn", input.payeeName.trim());
  if (Number.isFinite(input.amount) && input.amount > 0) {
    params.set("am", copyableAmount(input.amount));
  }
  params.set("cu", (input.currency || "INR").toUpperCase());
  if (input.reference && input.reference.trim() !== "") {
    params.set("tn", input.reference.trim());
  }
  return `upi://pay?${params.toString()}`;
}

export interface PaymentConfirmationCopy {
  title: string;
  statusLabel: string;
  explanation: string;
  /** True while the organizer still has to look at the proof. */
  awaitingOrganizer: boolean;
}

/**
 * Confirmation copy for a submitted payment. Phase 3.2 never verifies anything,
 * so every non-terminal status resolves to "pending verification".
 */
export function describePaymentConfirmation(status: PaymentStatus): PaymentConfirmationCopy {
  switch (status) {
    case "approved":
      return {
        title: "Payment approved",
        statusLabel: "Approved",
        explanation: "The organizer has confirmed your payment.",
        awaitingOrganizer: false,
      };
    case "rejected":
      return {
        title: "Payment rejected",
        statusLabel: "Rejected",
        explanation: "The organizer could not accept this payment. Please contact them.",
        awaitingOrganizer: false,
      };
    default:
      return {
        title: "Payment submitted",
        statusLabel: "Pending verification",
        explanation:
          "The organizer will verify your payment and confirm your entry. Keep your references handy.",
        awaitingOrganizer: true,
      };
  }
}

/** Human summary of the amount due, reused by page and confirmation. */
export function paymentAmountSummary(amount: number, currency: string): string {
  return formatPaymentAmount(amount, currency);
}

export const PROOF_RATE_LIMIT_MAX_ATTEMPTS = 5;
export const PROOF_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;

export interface ProofRateLimitOptions {
  maxAttempts?: number;
  windowMs?: number;
}

export interface ProofRateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
  /** Attempt timestamps still inside the window, oldest first. */
  attempts: readonly number[];
}

/**
 * Sliding-window limiter for payment proof submissions. Pure: callers own the
 * attempt list (a module map server-side, component state client-side), which
 * keeps the rule testable and identical on both sides.
 */
export function evaluateProofRateLimit(
  attempts: readonly number[],
  now: number,
  options: ProofRateLimitOptions = {},
): ProofRateLimitResult {
  const maxAttempts = options.maxAttempts ?? PROOF_RATE_LIMIT_MAX_ATTEMPTS;
  const windowMs = options.windowMs ?? PROOF_RATE_LIMIT_WINDOW_MS;
  const live = attempts
    .filter((at) => Number.isFinite(at) && now - at < windowMs)
    .sort((a, b) => a - b);

  if (live.length < maxAttempts) {
    return {
      allowed: true,
      remaining: maxAttempts - live.length - 1,
      retryAfterMs: 0,
      attempts: Object.freeze([...live, now]),
    };
  }

  const oldest = live[0]!;
  return {
    allowed: false,
    remaining: 0,
    retryAfterMs: Math.max(0, windowMs - (now - oldest)),
    attempts: Object.freeze(live),
  };
}

/** "2 minutes" / "45 seconds" — used in the rate-limit message. */
export function formatRetryAfter(retryAfterMs: number): string {
  const seconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

// ---------------------------------------------------------------------------
// Instruction directives
//
// The organizer's UPI mobile number is an optional presentation detail. It is
// carried inside the existing free-text payment instructions as a directive
// line so no schema, RPC or workflow changes are needed; the directive is
// stripped before the instructions are shown to the payer.
// ---------------------------------------------------------------------------

const MOBILE_DIRECTIVE = /^\s*\[mobile:\s*([+0-9 ()-]{6,20})\]\s*$/i;

/** Digits/plus only, trimmed — what gets copied into a UPI app. */
export function normalizeUpiMobileNumber(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  if (raw === "") return null;
  const cleaned = raw.replace(/[^\d+]/g, "");
  return cleaned.length >= 6 ? cleaned : null;
}

/** Reads the mobile directive out of a stored instructions blob. */
export function readUpiMobileNumber(instructions: string | null | undefined): string | null {
  for (const line of (instructions ?? "").split("\n")) {
    const match = MOBILE_DIRECTIVE.exec(line);
    if (match) return normalizeUpiMobileNumber(match[1] ?? null);
  }
  return null;
}

/** Instructions without any directive lines — safe to display verbatim. */
export function stripPaymentDirectives(instructions: string | null | undefined): string {
  return (instructions ?? "")
    .split("\n")
    .filter((line) => !MOBILE_DIRECTIVE.test(line))
    .join("\n")
    .trim();
}

/** Writes (or removes) the mobile directive, preserving the organizer's copy. */
export function withUpiMobileNumber(
  instructions: string | null | undefined,
  mobile: string | null | undefined,
): string | null {
  const body = stripPaymentDirectives(instructions);
  const normalized = normalizeUpiMobileNumber(mobile);
  const next = [normalized ? `[mobile: ${normalized}]` : null, body === "" ? null : body]
    .filter((part): part is string => part !== null)
    .join("\n");
  return next === "" ? null : next;
}

export interface PublicPaymentInstructionCopy {
  mobileNumber: string | null;
  text: string[];
}

/** Splits stored instruction blobs into the mobile number and display copy. */
export function parsePaymentInstructions(
  blobs: readonly (string | null | undefined)[],
): PublicPaymentInstructionCopy {
  let mobileNumber: string | null = null;
  const text: string[] = [];
  for (const blob of blobs) {
    mobileNumber ??= readUpiMobileNumber(blob);
    const body = stripPaymentDirectives(blob);
    if (body !== "") text.push(body);
  }
  return { mobileNumber, text };
}
