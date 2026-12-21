// Phase 7.2 — organizer manual decisions are blocked for gateway (Cashfree)
// payments. No network, no Supabase, no Cashfree call: the pure rule is
// asserted directly, and the database boundary is asserted against the
// migration source that ships to the database (same shape as the Phase 6.3
// manual-proof isolation test).

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  PAYMENT_GATEWAY_NOT_MANUAL,
  PAYMENT_GATEWAY_NOT_MANUAL_MESSAGE,
  allowsManualDecision,
  availableDecisions,
  isGatewayPayment,
  organizerDecisionsFor,
} from "@/lib/payment";

const MIGRATION = readFileSync(
  "db/migrations/20260855000000_block_manual_decision_for_gateway.sql",
  "utf8",
);
const SERVICE = readFileSync("src/services/payment/paymentVerification.functions.ts", "utf8");

const GUARD = MIGRATION.indexOf(`raise exception '${PAYMENT_GATEWAY_NOT_MANUAL}'`);

describe("domain guard", () => {
  it("classifies gateway vs manual methods", () => {
    expect(isGatewayPayment("gateway")).toBe(true);
    expect(isGatewayPayment("upi_qr")).toBe(false);
    expect(isGatewayPayment("bank_transfer")).toBe(false);
    expect(isGatewayPayment("upi_intent")).toBe(false);
    expect(isGatewayPayment(null)).toBe(false);
  });

  it("allows manual decisions only for manual methods", () => {
    expect(allowsManualDecision("upi_qr")).toBe(true);
    expect(allowsManualDecision("gateway")).toBe(false);
  });

  it("offers no organizer decision on a gateway payment in any status", () => {
    for (const status of ["submitted", "pending_verification", "approved", "rejected"] as const) {
      expect(organizerDecisionsFor({ status, method: "gateway" })).toEqual([]);
    }
  });

  it("keeps the existing manual decisions byte-for-byte", () => {
    for (const status of ["submitted", "pending_verification", "approved", "rejected"] as const) {
      expect(organizerDecisionsFor({ status, method: "upi_qr" })).toEqual(
        availableDecisions(status),
      );
    }
    // E/F/G — the manual approve, reject and re-upload paths still exist.
    expect(organizerDecisionsFor({ status: "pending_verification", method: "upi_qr" })).toContain(
      "approve",
    );
    expect(organizerDecisionsFor({ status: "pending_verification", method: "upi_qr" })).toContain(
      "reject",
    );
    expect(organizerDecisionsFor({ status: "pending_verification", method: "upi_qr" })).toContain(
      "request_reupload",
    );
    expect(organizerDecisionsFor({ status: "submitted", method: "bank_transfer" })).toContain(
      "reject",
    );
    expect(organizerDecisionsFor({ status: "rejected", method: "upi_intent" })).toContain(
      "request_reupload",
    );
  });
});

describe("database boundary (A, B, C)", () => {
  it("raises PAYMENT_GATEWAY_NOT_MANUAL for a gateway payment", () => {
    expect(GUARD).toBeGreaterThan(-1);
    expect(MIGRATION).toContain("if pay.method = 'gateway' then");
  });

  it("guards after the row is loaded and before the decision is resolved", () => {
    expect(GUARD).toBeGreaterThan(MIGRATION.indexOf("raise exception 'PAYMENT_NOT_FOUND'"));
    expect(GUARD).toBeLessThan(MIGRATION.indexOf("if _decision = 'approve' then"));
  });

  it("guards before every mutation: payment, audit, registration timeline, confirmation", () => {
    expect(GUARD).toBeLessThan(MIGRATION.indexOf("update public.registration_payments"));
    expect(GUARD).toBeLessThan(MIGRATION.indexOf("insert into public.registration_payment_events"));
    expect(GUARD).toBeLessThan(MIGRATION.indexOf("insert into public.registration_events"));
    expect(GUARD).toBeLessThan(MIGRATION.indexOf("organizer_confirm_registration"));
  });

  it("covers approve, reject and request_reupload with the single guard", () => {
    // The guard precedes the decision branch, so all three decisions hit it.
    for (const decision of ["approve", "reject", "request_reupload"]) {
      expect(GUARD).toBeLessThan(MIGRATION.indexOf(`_decision = '${decision}'`));
    }
  });

  it("preserves the manual decision behaviour unchanged", () => {
    expect(MIGRATION).toContain("raise exception 'PAYMENT_TRANSITION_INVALID'");
    expect(MIGRATION).toContain("raise exception 'PAYMENT_NOTE_REQUIRED'");
    expect(MIGRATION).toContain("raise exception 'PAYMENT_DECISION_INVALID'");
    expect(MIGRATION).toContain("reupload_requested_at = case when _decision = 'request_reupload'");
    expect(MIGRATION).toContain("public.organizer_confirm_registration(reg.id, _note)");
    expect(MIGRATION).toContain("'payment_approved'");
    expect(MIGRATION).toContain("'payment_rejected'");
    expect(MIGRATION).toContain("'payment_reupload_requested'");
  });

  it("is additive: it only re-creates the decision function", () => {
    expect(MIGRATION).toContain("create or replace function public.organizer_decide_payment");
    expect(MIGRATION).not.toMatch(/\bdrop table\b|\bdelete from\b|\btruncate\b|\balter table\b/i);
  });
});

describe("service layer (D)", () => {
  it("maps the SQL error code to an organizer-readable message", () => {
    expect(SERVICE).toContain("[PAYMENT_GATEWAY_NOT_MANUAL]: PAYMENT_GATEWAY_NOT_MANUAL_MESSAGE");
    expect(PAYMENT_GATEWAY_NOT_MANUAL_MESSAGE).toMatch(/cannot be decided manually/);
  });

  it("skips gateway rows in bulk before the decision RPC is called", () => {
    const preflight = SERVICE.indexOf("readPaymentMethods(context.supabase, data.payment_ids)");
    const skip = SERVICE.indexOf("if (isGatewayPayment(methods.get(id)))");
    const call = SERVICE.indexOf("await decide(context.supabase, id, data.decision, data.note)");
    expect(preflight).toBeGreaterThan(-1);
    expect(skip).toBeGreaterThan(preflight);
    expect(skip).toBeLessThan(call);
    // Reported through the existing bulk contract, never mutated.
    expect(SERVICE).toContain("failed.push({ id, message: PAYMENT_GATEWAY_NOT_MANUAL_MESSAGE })");
  });
});
