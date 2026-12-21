// Phase 3.1 — payment proof validation (ADR-0028 §7).
//
// Pure: the same rules run in the browser before an upload and inside the
// server function before the payment row is written. The screenshot is stored
// as an opaque artifact and read by a human: there is no automated extraction
// (ADR-0033).

import { PaymentConfigError, type PaymentProofInput } from "./types";

export const PROOF_MAX_BYTES = 5 * 1024 * 1024;

export const PROOF_ACCEPTED_TYPES: readonly string[] = Object.freeze([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

const EXTENSION_BY_TYPE: Readonly<Record<string, string>> = Object.freeze({
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
});

/** A UTR/RRN is 6–32 alphanumeric characters across Indian rails. */
const UTR_PATTERN = /^[A-Z0-9]{6,32}$/;

export interface ProofFileMeta {
  type: string;
  size: number;
}

export interface ProofFileValidation {
  ok: boolean;
  issues: readonly string[];
}

export function validatePaymentProofFile(file: ProofFileMeta): ProofFileValidation {
  const issues: string[] = [];
  if (!PROOF_ACCEPTED_TYPES.includes(file.type)) {
    issues.push("Upload a PNG, JPG or WebP screenshot");
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    issues.push("The screenshot appears to be empty");
  } else if (file.size > PROOF_MAX_BYTES) {
    issues.push("The screenshot must be 5 MB or smaller");
  }
  return { ok: issues.length === 0, issues: Object.freeze(issues) };
}

export function proofExtension(type: string): string {
  const extension = EXTENSION_BY_TYPE[type];
  if (!extension) throw new PaymentConfigError(`Unsupported screenshot type "${type}"`);
  return extension;
}

export function isUtr(value: string): boolean {
  return UTR_PATTERN.test(value.trim().toUpperCase());
}

/** Uppercases and strips separators; returns null for an absent UTR. */
export function normalizeUtr(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const cleaned = value.replace(/[\s-]/g, "").trim().toUpperCase();
  if (cleaned === "") return null;
  if (!isUtr(cleaned)) throw new PaymentConfigError("Enter a valid UTR / reference number");
  return cleaned;
}

/**
 * Builds the storage object path for a proof. The organization id is the first
 * folder so organizer read policies can authorise by membership; the
 * registration's unguessable public token is the capability for the anonymous
 * uploader.
 */
export function proofObjectPath(input: {
  organizationId: string;
  registrationToken: string;
  contentType: string;
  now?: number;
}): string {
  const extension = proofExtension(input.contentType);
  const stamp = input.now ?? Date.now();
  return `${input.organizationId}/${input.registrationToken}/proof-${stamp}.${extension}`;
}

export interface ProofValidation {
  screenshotPath: string | null;
  utr: string | null;
  notes: string | null;
}

/**
 * Validates a submitted proof payload. `requireScreenshot` comes from the
 * provider capabilities, so gateway providers can reuse this path later without
 * a screenshot.
 */
export function validatePaymentProof(
  input: PaymentProofInput,
  options: { requireScreenshot: boolean },
): ProofValidation {
  const issues: string[] = [];

  const screenshotPath = (input.screenshotPath ?? "").trim() || null;
  if (options.requireScreenshot && screenshotPath === null) {
    issues.push("A payment screenshot is required");
  }
  if (screenshotPath !== null && screenshotPath.length > 512) {
    issues.push("The screenshot reference is too long");
  }

  let utr: string | null = null;
  try {
    utr = normalizeUtr(input.utr);
  } catch (error) {
    issues.push(error instanceof Error ? error.message : String(error));
  }

  const notes = (input.notes ?? "").trim() || null;
  if (notes !== null && notes.length > 1000) issues.push("Notes must be 1000 characters or fewer");

  if (issues.length > 0) throw new PaymentConfigError(issues[0]!, issues);
  return { screenshotPath, utr, notes };
}
