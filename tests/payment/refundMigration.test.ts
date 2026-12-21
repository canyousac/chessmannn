// Phase 8.2 — refund database model & migration.
//
// The project's database tests are static SQL-contract tests (see
// tests/payment/gatewayContract.test.ts): the migration is read from disk and
// asserted against, so no Supabase project, no network and no Cashfree call is
// involved. These tests verify the schema contract the Phase 8.1 domain model
// (src/lib/payment/refund.ts) requires.

import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  REFUND_STATUSES,
  buildRefundIdempotencyKey,
  isCashfreeRefundablePayment,
} from "@/lib/payment";

const MIGRATION_NAME = "20260857000000_registration_payment_refunds.sql";
const MIGRATION = readFileSync(path.join(process.cwd(), "db/migrations", MIGRATION_NAME), "utf8");
const PAYMENTS_MIGRATION = readFileSync(
  path.join(process.cwd(), "db/migrations/20260803001000_registration_payments.sql"),
  "utf8",
);

/** Strip SQL comments so assertions never match prose in the header block. */
const SQL = MIGRATION.split("\n")
  .filter((line) => !line.trimStart().startsWith("--"))
  .join("\n");

describe("Phase 8.2 — registration_payment_refunds migration", () => {
  it("A. creates the refund table", () => {
    expect(SQL).toContain("create table if not exists public.registration_payment_refunds");
  });

  it("A. carries every column of the Phase 8.1 PaymentRefund entity", () => {
    const columns = [
      "id uuid primary key",
      "payment_id uuid not null",
      "registration_id uuid not null",
      "organization_id uuid not null",
      "tournament_id uuid",
      "provider public.payment_provider not null",
      "method public.payment_method not null",
      "amount numeric(10, 2) not null",
      "currency text not null",
      "status public.payment_refund_status not null",
      "reason text not null",
      "internal_note text",
      "requested_by uuid",
      "decided_at timestamptz",
      "provider_refund_id text",
      "provider_status text",
      "provider_idempotency_key text not null",
      "attempt integer not null",
      "created_at timestamptz not null",
      "updated_at timestamptz not null",
    ];
    for (const column of columns) expect(SQL).toContain(column);
  });

  it("B. accepts exactly the Phase 8.1 refund lifecycle values", () => {
    expect(SQL).toContain("create type public.payment_refund_status as enum");
    for (const status of REFUND_STATUSES) expect(SQL).toContain(`'${status}'`);
  });

  it("C. rejects invalid status values by typing the column as the enum", () => {
    // A dedicated enum type means any value outside the lifecycle is a
    // database error, not application-level validation.
    expect(SQL).toMatch(/status\s+public\.payment_refund_status not null default 'requested'/);
    expect(SQL).not.toContain("alter type public.payment_status");
  });

  it("D/E. requires a strictly positive refund amount", () => {
    expect(SQL).toContain("amount numeric(10, 2) not null check (amount > 0");
    // The payment table allows amount >= 0; a refund of zero is meaningless.
    expect(PAYMENTS_MIGRATION).toContain("check (amount >= 0");
  });

  it("D. keeps the project's exact-decimal money representation", () => {
    expect(SQL).not.toMatch(/\b(float|double precision|real)\b/i);
    expect(SQL).toContain("numeric(10, 2)");
  });

  it("F. requires attempt >= 1", () => {
    expect(SQL).toContain("attempt integer not null default 1 check (attempt >= 1");
  });

  it("G. rejects a duplicate provider idempotency key", () => {
    expect(SQL).toContain(
      "create unique index if not exists registration_payment_refunds_idempotency_key_unique\n  on public.registration_payment_refunds(provider_idempotency_key)",
    );
    // Unconditional: the key is NOT NULL, so every refund is guarded.
    expect(SQL).toContain("provider_idempotency_key text not null");
  });

  it("G. uses the same key shape the domain model builds", () => {
    expect(buildRefundIdempotencyKey("payment-1", 2)).toBe("cm_payment-1_r2");
    expect(MIGRATION).toContain("cm_<paymentId>_r<attempt>");
  });

  it("H/K. makes provider_refund_id unique per provider but allows NULL", () => {
    expect(SQL).toContain("registration_payment_refunds_provider_refund_unique");
    expect(SQL).toMatch(
      /registration_payment_refunds\(provider, provider_refund_id\)\s*\n\s*where provider_refund_id is not null/,
    );
    expect(SQL).not.toContain("provider_refund_id text not null");
  });

  it("I/J. allows multiple partial refunds and retry attempts on one payment", () => {
    // No unique constraint may collapse a payment's refunds into one row.
    expect(SQL).not.toMatch(/unique[^\n]*\(payment_id\)/i);
    expect(SQL).not.toMatch(/unique[^\n]*\(payment_id, attempt\)/i);
    expect(SQL).not.toMatch(/unique[^\n]*\(payment_id, status\)/i);
    const uniqueIndexes = SQL.match(/create unique index/gi) ?? [];
    expect(uniqueIndexes.length).toBe(2);
    // Distinct attempts produce distinct idempotency keys, so a failed
    // attempt 1 and a later attempt 2 coexist.
    expect(buildRefundIdempotencyKey("p", 1)).not.toBe(buildRefundIdempotencyKey("p", 2));
  });

  it("L. represents a manual UPI/QR refund without any gateway execution", () => {
    expect(SQL).toContain("registration_payment_refunds_manual_has_no_provider_id");
    expect(SQL).toMatch(/method = 'gateway' or provider_refund_id is null/);
    // Both provider and method are persisted, so a future gateway refund path
    // can refuse a manual payment from stored facts alone.
    expect(
      isCashfreeRefundablePayment({
        status: "approved",
        provider: "qr_upi",
        method: "upi_qr",
        amount: 100000,
        currency: "INR",
      }),
    ).toBe(false);
    expect(SQL).not.toMatch(/cashfree/i);
  });

  it("M. denies cross-organization access through the existing RLS model", () => {
    expect(SQL).toContain(
      "alter table public.registration_payment_refunds enable row level security",
    );
    expect(SQL).toContain(
      `using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'))`,
    );
    // Writes are organization admin or higher — the existing role model.
    const writePolicies = SQL.match(
      /with check \(public\.is_org_member\(organization_id, 'admin'\) or public\.has_role\(auth\.uid\(\), 'admin'\)\)/g,
    );
    expect(writePolicies?.length).toBe(2);
  });

  it("N. grants nothing to anonymous or public callers", () => {
    expect(SQL).not.toMatch(/grant[^\n;]*\bto\b[^\n;]*\banon\b/i);
    expect(SQL).toContain(
      "grant select, insert, update on public.registration_payment_refunds to authenticated",
    );
    expect(SQL).toContain("grant all on public.registration_payment_refunds to service_role");
    // Financial records are never deleted by an organizer client.
    expect(SQL).not.toMatch(/for delete/i);
    expect(SQL).not.toMatch(/grant[^\n;]*delete[^\n;]*to authenticated/i);
  });

  it("O. leaves registration_payments and registrations untouched", () => {
    expect(SQL).not.toMatch(/alter table public\.registration_payments/i);
    expect(SQL).not.toMatch(/alter table public\.registrations/i);
    expect(SQL).not.toMatch(/^\s*update\s+/im);
    expect(SQL).not.toMatch(/^\s*delete\s+from/im);
    expect(SQL).not.toMatch(/drop table|drop policy|drop column/i);
    // No denormalized refunded_amount anywhere: refund rows are the truth.
    expect(SQL).not.toMatch(/refunded_amount/i);
  });

  it("keeps refund state out of the payment status enum", () => {
    for (const status of REFUND_STATUSES) {
      expect(SQL).not.toContain(`alter type public.payment_status add value '${status}'`);
    }
    expect(SQL).toContain("public.payment_provider");
    expect(SQL).toContain("public.payment_method");
  });

  it("indexes the documented access patterns without redundant single-column indexes", () => {
    expect(SQL).toContain("registration_payment_refunds_payment_idx");
    expect(SQL).toContain("registration_payment_refunds_org_status_idx");
    expect(SQL).toContain("registration_payment_refunds_tournament_idx");
    expect(SQL).toContain("registration_payment_refunds_registration_idx");
    expect(SQL).toContain("registration_payment_refunds_in_flight_idx");
  });

  it("preserves the project's foreign-key and audit conventions", () => {
    expect(SQL).toContain("references public.registration_payments(id) on delete cascade");
    expect(SQL).toContain("references public.registrations(id) on delete cascade");
    expect(SQL).toContain("references public.organizations(id) on delete cascade");
    expect(SQL).toContain("references public.tournaments(id) on delete cascade");
    expect(SQL).toContain("references auth.users(id) on delete set null");
    expect(SQL).toContain("execute function public.set_updated_at()");
    // No second audit system: refund events reuse registration_payment_events.
    expect(SQL).not.toMatch(/create table[^\n]*refund_events/i);
  });
});
