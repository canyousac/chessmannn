// Phase 2 regression — public registration token generation must not depend on
// pgcrypto.
//
// `encode(gen_random_bytes(16), 'hex')` needs pgcrypto, which is not enabled in
// this project, so every anonymous submission failed with
//   function gen_random_bytes(integer) does not exist
// Tokens are now derived from core `gen_random_uuid()` via
// public.generate_public_token().

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { isPlausiblePublicToken } from "@/lib/registration/spam";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "db/migrations");
const TOKEN_MIGRATION = path.join(MIGRATIONS_DIR, "20260803000700_portable_public_token.sql");

/** Strips SQL line comments so assertions only look at executable statements. */
function executableSql(source: string): string {
  return source
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
}

/** Mirrors the SQL expression: replace(gen_random_uuid()::text, '-', ''). */
function generatePublicTokenLikeSql(): string {
  return crypto.randomUUID().replace(/-/g, "");
}

describe("public registration token generation", () => {
  it("no migration generates tokens with pgcrypto gen_random_bytes", () => {
    const offenders = readdirSync(MIGRATIONS_DIR)
      .filter((file) => file.endsWith(".sql"))
      .filter((file) =>
        executableSql(readFileSync(path.join(MIGRATIONS_DIR, file), "utf8")).includes(
          "gen_random_bytes",
        ),
      );
    expect(offenders).toEqual([]);
  });

  it("does not enable pgcrypto — no new database dependency", () => {
    const all = readdirSync(MIGRATIONS_DIR)
      .filter((file) => file.endsWith(".sql"))
      .map((file) => readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"))
      .join("\n");
    expect(executableSql(all)).not.toMatch(/create extension[^;]*pgcrypto/i);
  });

  it("ships a portable generator built on core gen_random_uuid()", () => {
    const sql = readFileSync(TOKEN_MIGRATION, "utf8");
    expect(sql).toContain("create or replace function public.generate_public_token()");
    expect(sql).toContain("replace(gen_random_uuid()::text, '-', '')");
    expect(sql).toContain(
      "grant execute on function public.generate_public_token() to anon, authenticated, service_role;",
    );
    // Both writers and the column default must use the helper.
    expect(sql).toContain("alter column public_token set default public.generate_public_token()");
    expect(sql).toContain("create or replace function public.public_submit_registration");
    expect(sql).toContain("create or replace function public.organizer_import_registrations");
    const uses = sql.match(/public\.generate_public_token\(\)/g) ?? [];
    expect(uses.length).toBeGreaterThanOrEqual(5);
  });

  it("produces tokens that satisfy the column constraints and the token guard", () => {
    for (let index = 0; index < 200; index += 1) {
      const token = generatePublicTokenLikeSql();
      expect(token).toMatch(/^[0-9a-f]{32}$/);
      // registration_forms: 16..64, registrations: 24..64
      expect(token.length).toBeGreaterThanOrEqual(24);
      expect(token.length).toBeLessThanOrEqual(64);
      expect(isPlausiblePublicToken(token)).toBe(true);
    }
  });

  it("produces unique tokens", () => {
    const tokens = new Set(Array.from({ length: 2000 }, generatePublicTokenLikeSql));
    expect(tokens.size).toBe(2000);
  });

  it("derives an 8-character uppercase reference like the SQL receipt does", () => {
    const token = generatePublicTokenLikeSql();
    const reference = token.slice(0, 8).toUpperCase();
    expect(reference).toMatch(/^[0-9A-F]{8}$/);
  });
});
