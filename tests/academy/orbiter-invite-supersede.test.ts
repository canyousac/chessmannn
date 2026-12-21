/**
 * Regression coverage for the production failure:
 *   invalid input value for enum orbiter_invite_status: "claimed"
 *
 * The enum was created in 20260839000000 with exactly
 * ('pending', 'accepted', 'revoked'); the direct-onboarding RPC used a value
 * that does not exist. These tests pin the enum vocabulary, the state the
 * provisioning RPC is allowed to use, and the credential/compensation contract
 * around a failed provisioning step.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isUsableCredentialResult } from "@/services/academy/orbiter-credentials";

const sql = (file: string) => readFileSync(resolve(process.cwd(), "db/migrations", file), "utf8");

const MANAGEMENT = sql("20260839000000_academy_orbiter_management.sql");
const ONBOARDING = sql("20260843000000_orbiter_direct_onboarding.sql");
const ENUM_FIX = sql("20260844000000_orbiter_invite_superseded_enum.sql");
const PROVISION_FIX = sql("20260845000000_orbiter_provision_superseded_invite.sql");

/** Migration body with `--` comment lines removed, so prose never satisfies an assertion. */
const code = (migration: string) =>
  migration
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");

const PROVISION_CODE = code(PROVISION_FIX);

/** Every label the enum has after all applied migrations. */
const enumLabels = (): string[] => {
  const created = MANAGEMENT.match(/create type public\.orbiter_invite_status as enum \(([^)]*)\)/);
  expect(created).not.toBeNull();
  const base = [...(created as RegExpMatchArray)[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  const added = [
    ...`${ENUM_FIX}${PROVISION_FIX}`.matchAll(
      /alter type public\.orbiter_invite_status add value(?: if not exists)? '([a-z_]+)'/g,
    ),
  ].map((m) => m[1]);
  return [...base, ...added];
};

describe("orbiter_invite_status vocabulary", () => {
  it("never contained 'claimed', which is why provisioning failed", () => {
    expect(enumLabels()).not.toContain("claimed");
    expect(ONBOARDING).toContain("set status = 'claimed'");
  });

  it("adds 'superseded' additively, in its own migration/transaction", () => {
    expect(enumLabels()).toEqual(["pending", "accepted", "revoked", "superseded"]);
    expect(ENUM_FIX).toMatch(
      /alter type public\.orbiter_invite_status add value if not exists 'superseded'/,
    );
    // A new enum label cannot be used in the transaction that created it.
    expect(ENUM_FIX).not.toMatch(/academy_provision_orbiter/i);
  });

  it("does not cast text around the enum or drop the constraint", () => {
    for (const migration of [ENUM_FIX, PROVISION_FIX]) {
      expect(migration).not.toMatch(/alter type public\.orbiter_invite_status .*(text|using)/i);
      expect(migration).not.toMatch(/drop type public\.orbiter_invite_status/i);
      expect(migration).not.toMatch(/drop table[^\n]*academy_orbiter_invite/i);
      expect(migration).not.toMatch(/delete from public\.academy_orbiter_invites/i);
    }
  });
});

describe("academy_provision_orbiter (fixed)", () => {
  it("closes a legacy pending invite with the valid 'superseded' state", () => {
    expect(PROVISION_FIX).toMatch(
      /update public\.academy_orbiter_invites\s+set status = 'superseded'/,
    );
    expect(PROVISION_FIX).toMatch(/and status = 'pending'/);
  });

  it("does not use 'claimed' and never records a fake user claim", () => {
    expect(PROVISION_CODE).not.toContain("'claimed'");
    expect(PROVISION_FIX).not.toMatch(/set status = 'accepted'/);
    expect(PROVISION_FIX).not.toMatch(/accepted_user_id\s*=/);
    expect(PROVISION_FIX).not.toMatch(/accepted_at\s*=/);
  });

  it("works without any legacy invite: the update simply matches no row", () => {
    // The invite update is a plain UPDATE ... WHERE, not a required precondition,
    // and it runs after membership/assignments were already provisioned.
    const membershipAt = PROVISION_FIX.indexOf("insert into public.organization_members");
    const assignmentsAt = PROVISION_FIX.indexOf("apply_orbiter_assignment");
    const inviteAt = PROVISION_FIX.indexOf("update public.academy_orbiter_invites");
    expect(membershipAt).toBeGreaterThan(-1);
    expect(assignmentsAt).toBeGreaterThan(membershipAt);
    expect(inviteAt).toBeGreaterThan(assignmentsAt);
    expect(PROVISION_FIX).not.toMatch(/if not found[^\n]*invite/i);
  });

  it("stays idempotent: no duplicate membership, assignment or permissions", () => {
    expect(PROVISION_FIX).toMatch(/on conflict \(organization_id, user_id\) do update/);
    // Assignments/permissions go through the existing upserting helper.
    expect(PROVISION_FIX).toMatch(/perform public\.apply_orbiter_assignment\(/);
    expect(PROVISION_FIX.match(/insert into public\.organization_members/g)).toHaveLength(1);
  });

  it("keeps every authorization guard from the original function", () => {
    expect(PROVISION_FIX).toMatch(/perform public\.assert_academy_admin\(_org_id\)/);
    expect(PROVISION_FIX).toMatch(/perform public\.assert_tournaments_in_academy\(_org_id/);
    expect(PROVISION_FIX).toMatch(/cannot convert academy % into an orbiter/);
    expect(PROVISION_FIX).toMatch(/security definer set search_path = public/);
    expect(PROVISION_FIX).not.toMatch(/security invoker/i);
  });

  it("audits only after provisioning succeeded, and without secrets", () => {
    const auditAt = PROVISION_FIX.indexOf("academy_record_audit_event");
    expect(auditAt).toBeGreaterThan(PROVISION_FIX.indexOf("assert_tournaments_in_academy"));
    expect(PROVISION_FIX).toMatch(/'orbiter_account_created'/);
    expect(PROVISION_FIX).not.toMatch(/password'?,\s*_?temporary/i);
    expect(PROVISION_FIX).not.toMatch(/service_role_key/i);
  });
});

describe("server flow around a failed provisioning step", () => {
  const HANDLER = readFileSync(
    resolve(process.cwd(), "src/services/academy/academy.functions.ts"),
    "utf8",
  );
  const createOrbiterAccount = HANDLER.slice(
    HANDLER.indexOf("export const createOrbiterAccount"),
    HANDLER.indexOf("async function findAuthUserIdByEmail"),
  );

  it("throws instead of returning success when the RPC errors", () => {
    expect(createOrbiterAccount).toMatch(/if \(error\) \{[\s\S]*throw serverError\(/);
  });

  it("deletes only an account it created itself as compensation", () => {
    expect(createOrbiterAccount).toMatch(
      /if \(createdNow && userId\)[\s\S]*admin\.auth\.admin\.deleteUser\(userId\)/,
    );
    expect(createOrbiterAccount.match(/deleteUser\(/g)).toHaveLength(1);
  });

  it("never resets or reuses an existing account's password", () => {
    expect(createOrbiterAccount).toMatch(
      /temporaryPassword: createdNow \? temporaryPassword : null/,
    );
    expect(createOrbiterAccount).not.toMatch(/updateUserById/);
  });

  it("refuses to report success with empty credentials", () => {
    expect(
      isUsableCredentialResult({
        email: "ravi@example.com",
        temporaryPassword: "Xk7mQp2rTz9w",
        userId: "4719b209-d57f-4b7f-b0a1-39fc0c95a8fd",
        accountExisted: false,
      }),
    ).toBe(true);
    expect(
      isUsableCredentialResult({
        email: "ravi@example.com",
        temporaryPassword: "",
        userId: "4719b209-d57f-4b7f-b0a1-39fc0c95a8fd",
        accountExisted: false,
      }),
    ).toBe(false);
    expect(
      isUsableCredentialResult({
        email: "ravi@example.com",
        temporaryPassword: null,
        userId: "4719b209-d57f-4b7f-b0a1-39fc0c95a8fd",
        accountExisted: true,
      }),
    ).toBe(true);
  });
});
