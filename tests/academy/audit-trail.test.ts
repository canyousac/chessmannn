/**
 * Sprint 5 regression tests — academy audit trail.
 *
 * Covers the pure audit vocabulary/presentation and the schema + RLS + writer
 * contract expressed in the migration (academy isolation, admin-only reads,
 * RPC-only writes, actor derived from auth.uid()).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  AUDIT_ACTIONS,
  actorLabel,
  auditActionCategory,
  auditActionLabel,
  describeAuditEvent,
  filterAuditEvents,
  humanizeAction,
  targetLabel,
  type AcademyAuditEvent,
} from "@/services/academy/audit-events";

const MIGRATION = readFileSync(
  resolve(process.cwd(), "db/migrations/20260841000000_academy_audit_log.sql"),
  "utf8",
);

const event = (overrides: Partial<AcademyAuditEvent> = {}): AcademyAuditEvent => ({
  id: "e1",
  createdAt: "2026-05-01T10:00:00.000Z",
  action: "orbiter_permissions_updated",
  actorUserId: "admin-1",
  actorRole: "admin",
  actorName: "Ada Admin",
  actorEmail: "ada@example.com",
  targetUserId: "orb-1",
  targetName: "Ollie Arbiter",
  targetEmail: "ollie@example.com",
  targetTournamentId: "t-1",
  tournamentName: "Spring Open",
  metadata: {},
  ...overrides,
});

// ---------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------

describe("audit vocabulary", () => {
  it("labels and categorises every known action", () => {
    for (const [action, meta] of Object.entries(AUDIT_ACTIONS)) {
      expect(auditActionLabel(action)).toBe(meta.label);
      expect(auditActionCategory(action)).toBe(meta.category);
    }
  });

  it("covers both the access lifecycle and operational work", () => {
    const categories = new Set(Object.values(AUDIT_ACTIONS).map((meta) => meta.category));
    expect(categories).toEqual(new Set(["access", "operation"]));
    expect(auditActionCategory("orbiter_access_revoked")).toBe("access");
    expect(auditActionCategory("checkin_marked")).toBe("operation");
  });

  it("degrades gracefully for an unknown action", () => {
    expect(auditActionCategory("future_action")).toBeNull();
    expect(auditActionLabel("future_action")).toBe("Future action");
    expect(humanizeAction("")).toBe("Unknown action");
  });
});

// ---------------------------------------------------------------------------
// Descriptions
// ---------------------------------------------------------------------------

describe("describeAuditEvent", () => {
  it("names granted and removed permissions", () => {
    const description = describeAuditEvent(
      event({
        metadata: {
          granted: ["results.record"],
          removed: ["checkin.mark"],
          before: { permissions: ["checkin.mark"] },
          after: { permissions: ["results.record"] },
        },
      }),
    );
    expect(description).toContain("results.record");
    expect(description).toContain("checkin.mark");
  });

  it("falls back to the resulting permission set when no diff was recorded", () => {
    expect(
      describeAuditEvent(event({ metadata: { after: { permissions: ["rounds.generate"] } } })),
    ).toBe("Permissions: rounds.generate");
  });

  it("renders an expiry change as before → after", () => {
    const description = describeAuditEvent(
      event({
        action: "orbiter_expiry_changed",
        metadata: { before: { expires_at: null }, after: { expires_at: "2026-06-01T09:00:00Z" } },
      }),
    );
    expect(description).toContain("no expiry");
    expect(description).toContain("→");
  });

  it("states that revocation keeps history", () => {
    expect(describeAuditEvent(event({ action: "orbiter_access_revoked" }))).toMatch(/history/i);
  });

  it("summarises bulk check-in counts", () => {
    expect(
      describeAuditEvent(
        event({ action: "checkin_bulk", metadata: { checked_in: 12, failed: 2 } }),
      ),
    ).toBe("12 checked in, 2 skipped");
  });

  it("never leaks raw ids for unknown actions", () => {
    expect(describeAuditEvent(event({ action: "future_action" }))).toBe("—");
  });
});

// ---------------------------------------------------------------------------
// Labels + filtering
// ---------------------------------------------------------------------------

describe("labels and filters", () => {
  it("prefers names, then emails, then invite metadata", () => {
    expect(actorLabel(event())).toBe("Ada Admin");
    expect(actorLabel(event({ actorName: null }))).toBe("ada@example.com");
    expect(actorLabel(event({ actorName: null, actorEmail: null }))).toBe("Unknown actor");
    expect(
      targetLabel(
        event({
          targetName: null,
          targetEmail: null,
          metadata: { email: "invited@example.com" },
        }),
      ),
    ).toBe("invited@example.com");
  });

  it("filters by action, actor, tournament and category", () => {
    const events = [
      event({ id: "a" }),
      event({ id: "b", action: "checkin_marked", actorUserId: "orb-1", targetTournamentId: "t-2" }),
    ];
    expect(filterAuditEvents(events, { category: "operation" }).map((e) => e.id)).toEqual(["b"]);
    expect(filterAuditEvents(events, { actorUserId: "admin-1" }).map((e) => e.id)).toEqual(["a"]);
    expect(filterAuditEvents(events, { tournamentId: "t-2" }).map((e) => e.id)).toEqual(["b"]);
    expect(filterAuditEvents(events, { action: "checkin_marked" }).map((e) => e.id)).toEqual(["b"]);
    expect(filterAuditEvents(events, {})).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Migration contract
// ---------------------------------------------------------------------------

describe("academy_audit_log migration contract", () => {
  it("scopes every row to an academy and keeps the trail on user deletion", () => {
    expect(MIGRATION).toMatch(
      /organization_id uuid not null references public\.organizations\(id\)/,
    );
    expect(MIGRATION).toMatch(/actor_user_id uuid references auth\.users\(id\) on delete set null/);
  });

  it("grants reads only, so writes must go through the definer function", () => {
    expect(MIGRATION).toContain("grant select on public.academy_audit_log to authenticated");
    expect(MIGRATION).not.toMatch(/grant[^;]*insert[^;]*academy_audit_log[^;]*authenticated/i);
    expect(MIGRATION).toContain("alter table public.academy_audit_log enable row level security");
  });

  it("restricts reads to admins of the owning academy", () => {
    expect(MIGRATION).toContain('create policy "academy_audit_log_select_admin"');
    expect(MIGRATION).toContain("public.is_org_member(organization_id, 'admin')");
  });

  it("derives the actor from the session and refuses cross-academy writes", () => {
    expect(MIGRATION).toContain("_uid uuid := auth.uid()");
    expect(MIGRATION).toContain("forbidden: not a member of this academy");
    expect(MIGRATION).toContain("forbidden: tournament belongs to another academy");
    expect(MIGRATION).not.toMatch(/_actor_user_id\s+uuid/);
  });

  it("emits a distinct event for each lifecycle change", () => {
    for (const action of [
      "orbiter_invited",
      "orbiter_invite_claimed",
      "orbiter_added",
      "orbiter_tournament_access_granted",
      "orbiter_tournament_access_removed",
      "orbiter_permissions_updated",
      "orbiter_expiry_changed",
      "orbiter_access_revoked",
      "orbiter_access_restored",
    ]) {
      expect(MIGRATION).toContain(`'${action}'`);
      expect(AUDIT_ACTIONS[action]).toBeDefined();
    }
  });

  it("keeps admin RPCs admin-guarded and preserves the restore-expiry rule", () => {
    expect(MIGRATION.match(/perform public\.assert_academy_admin\(_org_id\);/g)?.length).toBe(3);
    expect(MIGRATION).toContain("a new expiry is required to restore an expired assignment");
    expect(MIGRATION).toContain("expiry must be in the future");
  });
});
