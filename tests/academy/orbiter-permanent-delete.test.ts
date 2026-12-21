/**
 * Permanent Arbiter deletion — decision model, confirmation gate, and the SQL
 * guarantees of migration 20260848000000 (authorization, audit-before-delete,
 * audit retention, and "identity/access rows only").
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DELETE_CONFIRMATION_WORD,
  ORBITER_ROW_ACTION_LABELS,
  canDeleteOrbiterPermanently,
  isDeleteConfirmed,
  orbiterRowActions,
} from "@/services/academy/orbiter-admin-actions";
import { AUDIT_ACTIONS, auditActionCategory } from "@/services/academy/audit-events";

const MIGRATION = readFileSync(
  resolve(process.cwd(), "db/migrations/20260848000000_orbiter_permanent_delete.sql"),
  "utf8",
);
const CODE = MIGRATION.split("\n")
  .filter((line) => !line.trimStart().startsWith("--"))
  .join("\n");

const PREPARE = CODE.slice(CODE.indexOf("academy_prepare_orbiter_deletion"));

describe("menu + confirmation", () => {
  it("offers permanent deletion for active and removed arbiters", () => {
    expect(canDeleteOrbiterPermanently({ role: "orbiter", memberStatus: "active" })).toBe(true);
    expect(canDeleteOrbiterPermanently({ role: "orbiter", memberStatus: "suspended" })).toBe(true);
    expect(ORBITER_ROW_ACTION_LABELS.delete_permanently).toBe("Delete Arbiter permanently");
  });

  it("never offers deletion for owners, admins or members", () => {
    for (const role of ["owner", "admin", "member"] as const) {
      expect(orbiterRowActions({ role, memberStatus: "active" })).toEqual([]);
      expect(canDeleteOrbiterPermanently({ role, memberStatus: "active" })).toBe(false);
    }
  });

  it("keeps soft remove/restore alongside deletion", () => {
    expect(orbiterRowActions({ role: "orbiter", memberStatus: "active" })).toContain("remove");
    expect(orbiterRowActions({ role: "orbiter", memberStatus: "suspended" })).toContain("restore");
  });

  it("requires the typed confirmation word", () => {
    expect(DELETE_CONFIRMATION_WORD).toBe("DELETE");
    expect(isDeleteConfirmed("DELETE")).toBe(true);
    expect(isDeleteConfirmed("  DELETE ")).toBe(true);
    expect(isDeleteConfirmed("delete")).toBe(false);
    expect(isDeleteConfirmed("")).toBe(false);
  });
});

describe("SQL authorization", () => {
  it("asserts academy admin in both entry points", () => {
    expect(CODE).toMatch(
      /create or replace function public\.academy_prepare_orbiter_deletion[\s\S]*?assert_academy_admin/,
    );
    expect(CODE).toMatch(
      /create or replace function public\.academy_finalize_orbiter_deletion[\s\S]*?assert_academy_admin/,
    );
    expect(CODE).not.toMatch(/grant execute[\s\S]*orbiter_deletion[\s\S]*to anon/i);
  });

  it("rejects non-members, non-arbiters (owner/admin/member) and self-deletion", () => {
    expect(PREPARE).toContain("forbidden: user is not a member of this academy");
    expect(PREPARE).toContain("forbidden: target is not an orbiter");
    expect(PREPARE).toContain("forbidden: you cannot delete your own account");
    expect(PREPARE).toMatch(/_member\.role <> 'orbiter'/);
  });

  it("scopes every lookup and delete to the caller's academy", () => {
    const scoped = CODE.match(/organization_id = _org_id/g) ?? [];
    expect(scoped.length).toBeGreaterThanOrEqual(5);
    expect(CODE).not.toMatch(/delete from public\.organization_members\s*\n?\s*where user_id/);
  });
});

describe("what is deleted", () => {
  it("deletes membership, assignments, permissions and that orbiter's invites", () => {
    expect(CODE).toMatch(/delete from public\.orbiter_permissions/);
    expect(CODE).toMatch(/delete from public\.orbiter_tournament_access/);
    expect(CODE).toMatch(/delete from public\.academy_orbiter_invites/);
    expect(CODE).toMatch(/delete from public\.organization_members[\s\S]*?role = 'orbiter'/);
  });

  it("never deletes tournament or business data", () => {
    for (const table of [
      "tournaments",
      "players",
      "registrations",
      "registration_checkins",
      "rounds",
      "pairings",
      "results",
      "organizations",
      "profiles",
      "auth.users",
    ]) {
      expect(CODE).not.toMatch(new RegExp(`delete from (public\\.)?${table}\\b`, "i"));
    }
  });
});

describe("audit trail", () => {
  it("knows the orbiter_deleted action in TypeScript and SQL", () => {
    expect(AUDIT_ACTIONS.orbiter_deleted).toBeDefined();
    expect(auditActionCategory("orbiter_deleted")).toBe("access");
    expect(CODE).toContain("'orbiter_deleted'");
  });

  it("writes the audit event BEFORE any deletion, with identifying data", () => {
    const auditIndex = CODE.indexOf("'orbiter_deleted', _user_id");
    expect(auditIndex).toBeGreaterThan(-1);
    expect(CODE.indexOf("delete from")).toBeGreaterThan(auditIndex);
    const event = PREPARE.match(/academy_record_audit_event\([\s\S]*?\);/) as RegExpMatchArray;
    expect(event[0]).toContain("target_user_id");
    expect(event[0]).toContain("target_email");
  });

  it("never stores a credential in audit metadata", () => {
    const event = PREPARE.match(/academy_record_audit_event\([\s\S]*?\);/) as RegExpMatchArray;
    expect(event[0]).not.toMatch(/password|credential|token/i);
    expect(CODE).not.toMatch(/jsonb_build_object\([^)]*password/i);
  });

  it("keeps the trail immutable and survivable after the account is gone", () => {
    expect(CODE).not.toMatch(/delete from public\.academy_audit_log/i);
    expect(CODE).toMatch(
      /alter table public\.academy_audit_log\s*\n?\s*drop constraint if exists academy_audit_log_target_user_id_fkey/,
    );
  });
});

describe("academy-only removal contract", () => {
  it("uses a scoped retirement operation and never a global Auth delete", async () => {
    const { removeAcademyArbiter } = await import("@/services/academy/arbiter-identity");
    const calls: unknown[] = [];
    const client = {
      rpc: async (name: string, args: unknown) => {
        calls.push({ name, args });
        return { data: { userId: "record-1", email: null }, error: null };
      },
    } as never;
    expect(await removeAcademyArbiter(client, "academy-1", "record-1")).toEqual({
      userId: "record-1",
      email: null,
    });
    expect(calls).toEqual([
      {
        name: "academy_retire_arbiter_record",
        args: { _org_id: "academy-1", _record_id: "record-1" },
      },
    ]);
  });
  it("fails closed when migration is missing without falling back to Auth deletion", async () => {
    const { removeAcademyArbiter } = await import("@/services/academy/arbiter-identity");
    const client = { rpc: async () => ({ data: null, error: { code: "PGRST202" } }) } as never;
    await expect(removeAcademyArbiter(client, "academy-1", "record-1")).rejects.toThrow(
      /reviewed Arbiter identity migration/,
    );
  });
});
