/**
 * Regression: deleting a tournament must never delete its parent event or its
 * sibling tournaments. Covers the cascade helper, the server function source
 * and the database migrations (FKs, triggers, SQL functions).
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";

import { deleteTournamentsCascade } from "@/services/deletion/cascade";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const migrationsDir = resolve(process.cwd(), "db/migrations");
const migrations = readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .map((f) => ({ file: f, sql: readFileSync(resolve(migrationsDir, f), "utf8") }));

function recordingClient() {
  const deletes: { table: string; column: string; values: string[] }[] = [];
  const client = {
    from(table: string) {
      return {
        delete: () => ({
          in: (column: string, values: string[]) => {
            deletes.push({ table, column, values: [...values] });
            return Promise.resolve({ error: null });
          },
        }),
      };
    },
  };
  return { deletes, client: client as unknown as SupabaseClient };
}

const TARGET = "11111111-1111-4111-8111-111111111111";
const SIBLING = "22222222-2222-4222-8222-222222222222";

describe("deleting a tournament inside an event", () => {
  it("never deletes from the events table", async () => {
    const { deletes, client } = recordingClient();
    await deleteTournamentsCascade(client, [TARGET]);
    expect(deletes.some((d) => d.table === "events")).toBe(false);
  });

  it("only targets the chosen tournament, never a sibling or the whole event", async () => {
    const { deletes, client } = recordingClient();
    await deleteTournamentsCascade(client, [TARGET]);
    for (const d of deletes) {
      expect(d.values).toEqual([TARGET]);
      expect(d.column).not.toBe("event_id");
    }
    expect(deletes.at(-1)).toEqual({ table: "tournaments", column: "id", values: [TARGET] });
  });

  it("works the same for a standalone tournament", async () => {
    const { deletes, client } = recordingClient();
    await deleteTournamentsCascade(client, [SIBLING]);
    expect(deletes.at(-1)).toEqual({ table: "tournaments", column: "id", values: [SIBLING] });
  });

  it("the server function never references the events table or deleteEvent", () => {
    const src = read("src/services/tournament/tournaments.functions.ts");
    const start = src.indexOf("export const deleteTournament");
    const body = src.slice(start, src.indexOf("});", start));
    expect(body).not.toMatch(/from\("events"\)/);
    expect(body).not.toMatch(/deleteEvent/);
    expect(body).toMatch(/authorizeTournamentOperation/);
    expect(body).toMatch(/assertAcademyAdmin/);
  });
});

describe("database rules", () => {
  it("tournaments.event_id detaches (SET NULL) instead of cascading", () => {
    const sql = read("db/migrations/20260729001500_events.sql");
    expect(sql).toMatch(/event_id uuid references public\.events\(id\) on delete set null/);
  });

  it("no migration makes the events table depend on tournaments with a cascade", () => {
    for (const { file, sql } of migrations) {
      const alters = sql.match(/alter table public\.events[\s\S]*?;/gi) ?? [];
      for (const stmt of alters) {
        expect(stmt, file).not.toMatch(/references public\.tournaments[^,;]*on delete cascade/i);
      }
    }
  });

  it("no trigger or SQL function deletes events", () => {
    for (const { file, sql } of migrations) {
      expect(sql, file).not.toMatch(/delete\s+from\s+(public\.)?events\b/i);
    }
  });
});
