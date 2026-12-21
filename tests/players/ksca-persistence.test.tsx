// @vitest-environment jsdom
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { PlayerFormDialog } from "@/components/players/PlayerFormDialog";
import { insertPlayerRow, type Player } from "@/services/player/players.server";

vi.mock("@/services/player-lookup/lookup.functions", () => ({ lookupPlayerIdentifier: vi.fn() }));
afterEach(cleanup);
const org = "00000000-0000-0000-0000-000000000001";

// Test-only adapter: executes the real helper's INSERT in isolated PostgreSQL,
// never a hosted endpoint. The migration's actual trigger runs on every write.
function clientFor(db: PGlite): SupabaseClient {
  return {
    from: () => ({
      select: () => ({ eq: () => ({ not: async () => ({ data: [], error: null }) }) }),
      insert: (values: Record<string, unknown>) => ({
        select: () => ({
          single: async () => {
            const columns = Object.keys(values);
            const result = await db.query<Player>(
              `insert into players (${columns.map((key) => `"${key}"`).join(",")}) values (${columns.map((_, i) => `$${i + 1}`).join(",")}) returning *`,
              Object.values(values),
            );
            return { data: result.rows[0], error: null };
          },
        }),
      }),
    }),
  } as unknown as SupabaseClient;
}
function wrap(node: React.ReactNode) {
  return <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>;
}

it("Add Player persists KSCA through the real insert helper, database restart and Edit Player reopen", async () => {
  const directory = mkdtempSync(join(tmpdir(), "ksca-persistence-"));
  let db = new PGlite(directory);
  try {
    await db.exec(`create role anon; create role authenticated;
      create type registration_field_type as enum ('text');
      create table players (id uuid primary key, organization_id uuid, name text, rating int, gender text, dob date, phone text, email text, federation text, club_id uuid, external_id text, player_type text, avatar_slug text, created_at timestamptz default now(), updated_at timestamptz default now());
      create table clubs (id uuid, organization_id uuid, name text);
      create table registrations (id uuid, organization_id uuid, form_id uuid, player_id uuid, full_name text, rating int, dob date, phone text, email text, federation text, external_id text, answers jsonb);
      create table registration_form_fields (form_id uuid, field_key text, field_type registration_field_type);`);
    await db.exec(readFileSync("db/migrations/20261104000000_player_federation_ids.sql", "utf8"));
    let stored: Player | undefined;
    const submit = vi.fn(async (input) => {
      stored = await insertPlayerRow(clientFor(db), org, input);
    });
    const view = render(
      wrap(<PlayerFormDialog open clubs={[]} onOpenChange={() => {}} onSubmit={submit} />),
    );
    await userEvent.type(screen.getByLabelText(/^Name/), "KSCA persistence test");
    await userEvent.type(screen.getByLabelText("KSCA ID"), "KSCA-1234");
    await userEvent.type(screen.getByLabelText("External ID"), "CFC-456");
    await userEvent.click(screen.getByRole("button", { name: "Create", exact: true }));
    await waitFor(() => expect(stored?.ksca_id).toBe("KSCA-1234"));
    const id = stored?.id;
    if (!id) throw new Error("No inserted player ID");
    view.unmount();
    await db.close();
    db = new PGlite(directory);
    const reopened = (await db.query<Player>("select * from players where id = $1", [id])).rows[0];
    if (!reopened) throw new Error("Saved player missing after database restart");
    expect(reopened).toMatchObject({
      ksca_id: "KSCA-1234",
      fide_id: null,
      aicf_id: null,
      external_id: "CFC-456",
    });
    render(
      wrap(
        <PlayerFormDialog
          open
          clubs={[]}
          initial={reopened}
          onOpenChange={() => {}}
          onSubmit={() => {}}
        />,
      ),
    );
    expect((screen.getByLabelText("KSCA ID") as HTMLInputElement).value).toBe("KSCA-1234");
    expect((screen.getByLabelText("External ID") as HTMLInputElement).value).toBe("CFC-456");
  } finally {
    await db.close();
    rmSync(directory, { recursive: true, force: true });
  }
}, 30_000);
