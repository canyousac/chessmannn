// Phase 7.3 — organizer payment data projection.
//
// Pure projection tests: no Supabase, no network, no payment API call, no
// mutation. The raw row shapes mirror the columns the organizer queries
// select, so the mapping is asserted directly.

import { describe, expect, it } from "vitest";

import { buildPaymentTimeline } from "@/lib/payment";
import {
  PAYMENT_DETAIL_COLUMNS,
  PAYMENT_EVENT_COLUMNS,
  PAYMENT_ROW_COLUMNS,
  toGatewayEvents,
  toInboxRow,
  toReviewPayment,
  toTimelineRows,
  type RawDetailRow,
  type RawPaymentEventRow,
  type RawPaymentRow,
} from "@/services/payment/paymentVerification.projection";

const REGISTRATION = {
  id: "reg-1",
  registration_number: "R-001",
  full_name: "Ada Lovelace",
  phone: "+919000000000",
  email: "ada@example.com",
  status: "approved",
};

const gatewayRow: RawPaymentRow = {
  id: "pay-gw",
  registration_id: "reg-1",
  status: "approved",
  amount: "500.00",
  currency: "INR",
  utr: null,
  screenshot_path: null,
  submitted_at: "2026-08-01T10:00:00.000Z",
  verified_at: "2026-08-01T10:05:00.000Z",
  reupload_requested_at: null,
  provider: "cashfree",
  method: "gateway",
  provider_order_id: "order_abc",
  provider_payment_id: "cfpay_123",
  provider_status: "PAID",
  attempt_count: 2,
  paid_at: "2026-08-01T10:04:30.000Z",
  failure_reason: null,
  registrations: REGISTRATION,
};

const manualRow: RawPaymentRow = {
  id: "pay-manual",
  registration_id: "reg-2",
  status: "pending_verification",
  amount: "250.50",
  currency: "INR",
  utr: "UTR123456",
  screenshot_path: "org/proof.png",
  submitted_at: "2026-08-02T09:00:00.000Z",
  verified_at: null,
  reupload_requested_at: null,
  provider: "qr_upi",
  method: "upi_qr",
  registrations: { ...REGISTRATION, id: "reg-2", registration_number: "R-002" },
};

const detailBase = {
  organization_id: "org-1",
  tournament_id: "tour-1",
  notes: "payer note",
  verification_note: "verification note",
  internal_notes: "internal note",
  screenshot_uploaded_at: "2026-08-02T09:00:05.000Z",
  created_at: "2026-08-02T08:59:00.000Z",
  updated_at: "2026-08-02T09:01:00.000Z",
};

describe("A — Cashfree inbox row projection", () => {
  const row = toInboxRow(gatewayRow);

  it("projects provider and method from the stored columns", () => {
    expect(row.provider).toBe("cashfree");
    expect(row.method).toBe("gateway");
    expect(row.isGateway).toBe(true);
  });

  it("projects the gateway identifiers and status", () => {
    expect(row.providerOrderId).toBe("order_abc");
    expect(row.providerPaymentId).toBe("cfpay_123");
    expect(row.providerStatus).toBe("PAID");
  });

  it("projects attempt count, paid_at and failure reason", () => {
    expect(row.attemptCount).toBe(2);
    expect(row.paidAt).toBe("2026-08-01T10:04:30.000Z");
    expect(row.failureReason).toBeNull();
  });

  it("preserves the existing inbox fields", () => {
    expect(row.id).toBe("pay-gw");
    expect(row.registrationId).toBe("reg-1");
    expect(row.registrationNumber).toBe("R-001");
    expect(row.playerName).toBe("Ada Lovelace");
    expect(row.amount).toBe(500);
    expect(row.currency).toBe("INR");
    expect(row.status).toBe("approved");
  });

  it("selects the gateway columns and no credentials", () => {
    for (const column of [
      "provider",
      "method",
      "provider_order_id",
      "provider_payment_id",
      "provider_status",
      "attempt_count",
      "paid_at",
      "failure_reason",
    ]) {
      expect(PAYMENT_ROW_COLUMNS).toContain(column);
    }
    for (const secret of ["app_id", "secret", "signature", "authorization", "idempotency"]) {
      expect(PAYMENT_ROW_COLUMNS).not.toContain(secret);
      expect(PAYMENT_DETAIL_COLUMNS).not.toContain(secret);
      expect(PAYMENT_EVENT_COLUMNS).not.toContain(secret);
    }
  });
});

describe("B — Cashfree review detail projection", () => {
  const detail = toReviewPayment({ ...gatewayRow, ...detailBase } as RawDetailRow);

  it("exposes the core payment information", () => {
    expect(detail.id).toBe("pay-gw");
    expect(detail.registrationId).toBe("reg-1");
    expect(detail.provider).toBe("cashfree");
    expect(detail.method).toBe("gateway");
    expect(detail.status).toBe("approved");
    expect(detail.amount).toBe(500);
    expect(detail.currency).toBe("INR");
    expect(detail.submittedAt).toBe("2026-08-01T10:00:00.000Z");
    expect(detail.createdAt).toBe(detailBase.created_at);
    expect(detail.updatedAt).toBe(detailBase.updated_at);
  });

  it("exposes every gateway field", () => {
    expect(detail.providerOrderId).toBe("order_abc");
    expect(detail.providerPaymentId).toBe("cfpay_123");
    expect(detail.providerStatus).toBe("PAID");
    expect(detail.attemptCount).toBe(2);
    expect(detail.paidAt).toBe("2026-08-01T10:04:30.000Z");
    expect(detail.failureReason).toBeNull();
  });
});

describe("C — manual payment regression", () => {
  const detail = toReviewPayment({ ...manualRow, ...detailBase } as RawDetailRow);

  it("keeps screenshot, UTR, notes and verification fields", () => {
    expect(detail.hasScreenshot).toBe(true);
    expect(detail.utr).toBe("UTR123456");
    expect(detail.payerNote).toBe("payer note");
    expect(detail.verificationNote).toBe("verification note");
    expect(detail.internalNotes).toBe("internal note");
    expect(detail.screenshotUploadedAt).toBe(detailBase.screenshot_uploaded_at);
    expect(detail.email).toBe("ada@example.com");
    expect(detail.registrationStatus).toBe("approved");
    expect(detail.reuploadRequestedAt).toBeNull();
  });

  it("leaves gateway fields null and never classifies manual as gateway", () => {
    expect(detail.isGateway).toBe(false);
    expect(detail.provider).toBe("qr_upi");
    expect(detail.method).toBe("upi_qr");
    expect(detail.providerOrderId).toBeNull();
    expect(detail.providerPaymentId).toBeNull();
    expect(detail.providerStatus).toBeNull();
    expect(detail.attemptCount).toBeNull();
    expect(detail.paidAt).toBeNull();
    expect(detail.failureReason).toBeNull();
  });

  it("reads a historical row with no gateway columns at all", () => {
    const legacy: RawPaymentRow = {
      id: "pay-old",
      registration_id: "reg-9",
      status: "approved",
      amount: 100,
      currency: "INR",
      utr: "OLDUTR",
      screenshot_path: "org/old.png",
      submitted_at: "2025-01-01T00:00:00.000Z",
      verified_at: "2025-01-02T00:00:00.000Z",
      reupload_requested_at: null,
    };
    const row = toInboxRow(legacy);
    expect(row.playerName).toBe("Unknown");
    expect(row.provider).toBeNull();
    expect(row.method).toBeNull();
    expect(row.isGateway).toBe(false);
    expect(row.attemptCount).toBeNull();
  });
});

describe("D — mixed payment records", () => {
  it("projects gateway and manual rows in one page without errors", () => {
    const rows = [gatewayRow, manualRow].map(toInboxRow);
    expect(rows.map((row) => row.isGateway)).toEqual([true, false]);
    expect(rows.map((row) => row.provider)).toEqual(["cashfree", "qr_upi"]);
    expect(rows.map((row) => row.amount)).toEqual([500, 250.5]);
  });
});

describe("E — timeline regression", () => {
  const events: RawPaymentEventRow[] = [
    {
      id: "evt-2",
      event_type: "payment_approved",
      from_status: "pending_verification",
      to_status: "approved",
      note: "auto-confirmed",
      created_at: "2026-08-01T10:05:00.000Z",
      provider: "cashfree",
      provider_event_id: "cf-evt-1",
      processing_status: "processed",
      processed_at: "2026-08-01T10:05:01.000Z",
    },
  ];

  it("keeps the existing submitted-first timeline shape", () => {
    const timeline = buildPaymentTimeline(
      toTimelineRows("pay-gw", gatewayRow.submitted_at, events),
    );
    expect(timeline).toHaveLength(2);
    expect(timeline[0]!.eventType).toBe("payment_submitted");
    expect(timeline[1]!.eventType).toBe("payment_approved");
    expect(timeline[1]!.fromStatus).toBe("pending_verification");
    expect(timeline[1]!.toStatus).toBe("approved");
    expect(timeline[1]!.detail).toBe("auto-confirmed");
  });

  it("exposes gateway audit metadata without payloads or secrets", () => {
    const [event] = toGatewayEvents(events);
    expect(event).toMatchObject({
      id: "evt-2",
      eventType: "payment_approved",
      provider: "cashfree",
      providerEventId: "cf-evt-1",
      processingStatus: "processed",
      fromStatus: "pending_verification",
      toStatus: "approved",
      processedAt: "2026-08-01T10:05:01.000Z",
    });
    expect(Object.keys(event!)).not.toContain("payload");
    expect(Object.keys(event!)).not.toContain("signature");
  });
});
