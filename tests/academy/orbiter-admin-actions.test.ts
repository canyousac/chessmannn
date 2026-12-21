/**
 * Sprint 7 — Admin row actions: temporary password reset + Arbiter removal.
 *
 * Covers the pure decision model, the one-time credential contract, and the SQL
 * guarantees of migration 20260847000000 (authorization, revocation-not-delete,
 * and the rule that a temporary password never reaches the audit trail).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ORBITER_ROW_ACTION_LABELS,
  canRemoveOrbiter,
  canResetOrbiterPassword,
  isUsablePasswordResetResult,
  orbiterRowActions,
} from "@/services/academy/orbiter-admin-actions";
import { AUDIT_ACTIONS, auditActionCategory } from "@/services/academy/audit-events";
import {
  MIN_PASSWORD_LENGTH,
  generateTemporaryPassword,
} from "@/services/academy/orbiter-credentials";

const MIGRATION = readFileSync(
  resolve(process.cwd(), "db/migrations/20260847000000_orbiter_admin_actions.sql"),
  "utf8",
);
const CODE = MIGRATION.split("\n")
  .filter((line) => !line.trimStart().startsWith("--"))
  .join("\n");

describe("row action menu", () => {
  it("offers manage / reset / remove for an active orbiter", () => {
    expect(orbiterRowActions({ role: "orbiter", memberStatus: "active" })).toEqual([
      "manage_access",
      "reset_password",
      "remove",
      "delete_permanently",
    ]);
  });

  it("gives owners, admins and members no orbiter actions", () => {
    for (const role of ["owner", "admin", "member"] as const) {
      expect(orbiterRowActions({ role, memberStatus: "active" })).toEqual([]);
      expect(canResetOrbiterPassword({ role, memberStatus: "active" })).toBe(false);
      expect(canRemoveOrbiter({ role, memberStatus: "active" })).toBe(false);
    }
  });

  it("replaces reset/remove with restore once the orbiter is removed", () => {
    const actions = orbiterRowActions({ role: "orbiter", memberStatus: "suspended" });
    expect(actions).toEqual(["manage_access", "restore", "delete_permanently"]);
    expect(canResetOrbiterPassword({ role: "orbiter", memberStatus: "suspended" })).toBe(false);
  });

  it("only manages access for a legacy pending invite (no auth account yet)", () => {
    expect(orbiterRowActions({ role: "orbiter", memberStatus: "active", pending: true })).toEqual([
      "manage_access",
    ]);
  });

  it("labels every action", () => {
    expect(ORBITER_ROW_ACTION_LABELS.reset_password).toBe("Generate temporary password");
    expect(ORBITER_ROW_ACTION_LABELS.remove).toBe("Remove Arbiter");
  });
});

describe("one-time reset result", () => {
  it("accepts a complete result", () => {
    expect(
      isUsablePasswordResetResult({
        email: "a@b.co",
        temporaryPassword: generateTemporaryPassword(),
        userId: "11111111-1111-1111-1111-111111111111",
      }),
    ).toBe(true);
  });

  it("rejects opaque / partial failures so no empty panel opens", () => {
    expect(isUsablePasswordResetResult(null)).toBe(false);
    expect(isUsablePasswordResetResult(new Response("nope"))).toBe(false);
    expect(isUsablePasswordResetResult({ email: "a@b.co", userId: "x" })).toBe(false);
    expect(
      isUsablePasswordResetResult({ email: "a@b.co", userId: "x", temporaryPassword: "short" }),
    ).toBe(false);
  });

  it("reuses the existing generator: repeat resets produce distinct passwords", () => {
    const a = generateTemporaryPassword();
    const b = generateTemporaryPassword();
    expect(a).not.toEqual(b);
    expect(a.length).toBeGreaterThanOrEqual(MIN_PASSWORD_LENGTH);
    expect(a).toMatch(/^[A-HJ-NP-Za-km-z2-9]+$/);
  });
});

describe("audit vocabulary", () => {
  it("adds the new access actions in TypeScript and SQL", () => {
    for (const action of ["orbiter_password_reset", "orbiter_removed", "orbiter_restored"]) {
      expect(AUDIT_ACTIONS[action]).toBeDefined();
      expect(auditActionCategory(action)).toBe("access");
      expect(CODE).toContain(`'${action}'`);
    }
  });

  it("never writes a credential into audit metadata", () => {
    expect(CODE).not.toMatch(/temporary_password|_password\b\s*,\s*jsonb_build_object/i);
    const resetAudit = CODE.match(
      /academy_record_audit_event\(\s*_org_id, 'orbiter_password_reset'[\s\S]*?\);/,
    );
    expect(resetAudit).not.toBeNull();
    expect((resetAudit as RegExpMatchArray)[0]).toContain("target_email");
    expect((resetAudit as RegExpMatchArray)[0]).not.toMatch(/password['"]?\s*,\s*_?[a-z]*pass/i);
  });
});

describe("SQL authorization guarantees", () => {
  it("asserts academy admin in every new entry point", () => {
    expect(CODE).toMatch(
      /create or replace function public\.academy_orbiter_reset_target[\s\S]*?assert_academy_admin/,
    );
    expect(CODE).toMatch(
      /create or replace function public\.academy_set_orbiter_membership[\s\S]*?assert_academy_admin/,
    );
  });

  it("refuses non-orbiter targets and cross-academy users", () => {
    expect(CODE).toContain("forbidden: user is not a member of this academy");
    expect(CODE).toContain("forbidden: target is not an orbiter");
    // Membership is always looked up scoped to the caller's academy.
    expect(
      CODE.match(/where organization_id = _org_id and user_id = _user_id/g)?.length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("refuses to reset a removed orbiter before access is restored", () => {
    expect(CODE).toContain("orbiter access has been removed; restore it first");
  });

  it("forces the existing password-change gate after a reset", () => {
    expect(CODE).toMatch(/set must_change_password = true/);
    expect(CODE).toContain("academy_mark_orbiter_password_reset");
  });

  it("removes by revoking, never deleting, and never touches auth users", () => {
    expect(CODE).toContain("set status = 'revoked', revoked_at = now()");
    expect(CODE).toContain("set status = 'suspended'");
    expect(CODE).not.toMatch(/delete\s+from/i);
    expect(CODE).not.toMatch(/auth\.users\s*\)?\s*(delete|drop)/i);
  });

  it("does not touch permissions or expiry on reset/remove", () => {
    expect(CODE).not.toMatch(/public\.orbiter_permissions\b/);
    expect(CODE).not.toMatch(/set expires_at/);
  });

  it("stores no password anywhere", () => {
    expect(CODE).not.toMatch(/create table/i);
    expect(CODE).not.toMatch(/insert into[\s\S]{0,80}password/i);
  });
});
