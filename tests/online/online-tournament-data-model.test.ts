/**
 * Online Tournaments, Phase 2 — data model guards.
 *
 * These tests pin the contract the migration and the application model share,
 * and the invariants the phase promises: offline stays the default, tokens are
 * not stored on the integration record, and nothing here talks to a provider.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  ONLINE_INTEGRATION_STATUSES,
  ONLINE_PROVIDERS,
  ONLINE_TOURNAMENT_FORMATS,
  TOURNAMENT_MODES,
  isActiveIntegrationStatus,
} from "@/services/online/online-tournaments.types";
import { tournamentInputSchema } from "@/services/tournament/tournaments.schema";
import { SELECT_COLS } from "@/services/tournament/tournaments.functions";

const MIGRATION = "db/migrations/20260878000000_online_tournament_mode.sql";
const sql = readFileSync(resolve(process.cwd(), MIGRATION), "utf8");

/** Executable statements only: the reversal recipe lives in trailing comments. */
const executableSql = sql
  .split("\n")
  .filter((line) => !line.trimStart().startsWith("--"))
  .join("\n");

describe("Phase 2 — tournament mode", () => {
  it("offers exactly offline and online", () => {
    expect(TOURNAMENT_MODES).toEqual(["offline", "online"]);
  });

  it("defaults to offline when a creator omits the mode", () => {
    const parsed = tournamentInputSchema.parse({ name: "Summer Open", num_rounds: 5 });
    expect(parsed.mode).toBe("offline");
  });

  it("accepts an explicit online choice", () => {
    const parsed = tournamentInputSchema.parse({
      name: "Online Blitz",
      num_rounds: 7,
      mode: "online",
    });
    expect(parsed.mode).toBe("online");
  });

  it("rejects anything outside the constrained values", () => {
    expect(() =>
      tournamentInputSchema.parse({ name: "X", num_rounds: 3, mode: "hybrid" }),
    ).toThrow();
  });

  it("reads the mode column back with the tournament", () => {
    expect(SELECT_COLS).toContain("mode");
  });

  it("adds the column non-destructively, defaulted to offline", () => {
    expect(sql).toMatch(
      /alter table public\.tournaments\s+add column if not exists mode public\.tournament_mode not null default 'offline'/i,
    );
    // Nothing existing may be dropped or rewritten by this migration.
    expect(executableSql).not.toMatch(/drop table public\.tournaments/i);
    expect(executableSql).not.toMatch(/drop column/i);
    expect(executableSql).not.toMatch(/update public\.tournaments/i);
  });
});

describe("Phase 2 — online_tournament_integrations", () => {
  it("creates the table referencing the existing tournaments table", () => {
    expect(sql).toMatch(/create table if not exists public\.online_tournament_integrations/i);
    expect(sql).toMatch(
      /tournament_id uuid not null references public\.tournaments\(id\) on delete cascade/i,
    );
  });

  it("declares every logical field", () => {
    for (const field of [
      "id uuid primary key",
      "provider public.online_provider",
      "external_tournament_id text",
      "external_tournament_type public.online_tournament_format",
      "status public.online_integration_status",
      "metadata jsonb",
      "created_at timestamptz",
      "updated_at timestamptz",
    ]) {
      expect(sql).toContain(field);
    }
  });

  it("prevents duplicate active integrations per tournament and per external id", () => {
    expect(sql).toMatch(
      /create unique index if not exists online_tournament_integrations_active_tournament_key[\s\S]*?\(tournament_id\)[\s\S]*?where status <> 'detached'/i,
    );
    expect(sql).toMatch(
      /create unique index if not exists online_tournament_integrations_active_external_key[\s\S]*?\(provider, external_tournament_id\)/i,
    );
  });

  it("uses the existing tournament authorization helpers for RLS", () => {
    expect(sql).toMatch(
      /alter table public\.online_tournament_integrations enable row level security/i,
    );
    expect(sql).toContain("public.can_read_tournament(tournament_id)");
    expect(sql).toContain("public.can_write_tournament(tournament_id)");
    // Writes are staff-only; no anon grant at all.
    expect(sql).not.toMatch(/grant[^;]*online_tournament_integrations to anon/i);
  });

  it("stores no credentials of any kind", () => {
    const tableSql = executableSql.slice(
      executableSql.indexOf("create table if not exists public.online_tournament_integrations"),
    );
    expect(tableSql).not.toMatch(/token|secret|password|api_key/i);
  });

  it("keeps the provider list extensible and the formats distinguishable", () => {
    expect(ONLINE_PROVIDERS).toContain("lichess");
    expect(ONLINE_TOURNAMENT_FORMATS).toEqual(["unspecified", "swiss", "arena"]);
    expect(sql).toContain("create type public.online_provider as enum ('lichess')");
  });

  it("models the link lifecycle without claiming an external tournament exists", () => {
    expect(ONLINE_INTEGRATION_STATUSES).toEqual([
      "draft",
      "linking",
      "linked",
      "failed",
      "detached",
    ]);
    expect(isActiveIntegrationStatus("draft")).toBe(true);
    expect(isActiveIntegrationStatus("detached")).toBe(false);
    // A record may only claim 'linked' once it actually has an external id.
    expect(sql).toMatch(/check \(status <> 'linked' or external_tournament_id is not null\)/i);
  });
});
