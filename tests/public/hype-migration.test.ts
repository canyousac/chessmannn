import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  resolve(process.cwd(), "db/migrations/20261223000000_tournament_listing_hypes.sql"),
  "utf8",
);

describe("Join the Hype migration", () => {
  it("creates one active hype per user and listing at the database level", () => {
    expect(migration).toMatch(/create table if not exists public\.tournament_listing_hypes/);
    expect(migration).toMatch(/unique \(listing_type, listing_id, user_id\)/);
    expect(migration).toMatch(/listing_type in \('event', 'tournament'\)/);
    expect(migration).toMatch(/references auth\.users\(id\) on delete cascade/);
  });

  it("enables RLS and never grants anonymous table reads", () => {
    expect(migration).toMatch(
      /alter table public\.tournament_listing_hypes enable row level security/,
    );
    expect(migration).toMatch(
      /revoke all on table public\.tournament_listing_hypes from public, anon, authenticated/,
    );
    expect(migration).toMatch(
      /grant select on table public\.tournament_listing_hypes to authenticated/,
    );
    expect(migration).toMatch(/using \(user_id = auth\.uid\(\)\)/);
    expect(migration).not.toMatch(
      /grant (select|insert|delete|all) on table public\.tournament_listing_hypes to anon/,
    );
  });

  it("validates eligible public targets and blocks unauthenticated or arbitrary writes", () => {
    expect(migration).toMatch(/when 'event' then exists/);
    expect(migration).toMatch(/e\.status::text in \('published', 'running'\)/);
    expect(migration).toMatch(/t\.is_public/);
    expect(migration).toMatch(/t\.status::text in \('registration', 'running'\)/);
    expect(migration).toMatch(
      /if _uid is null then\s*raise exception 'not_authenticated' using errcode = '42501'/,
    );
    expect(migration).toMatch(
      /if not public\.listing_hype_target_is_public\(_listing_type, _listing_id\)/,
    );
    expect(migration).toMatch(
      /on conflict on constraint tournament_listing_hypes_one_per_user do nothing/,
    );
    expect(migration).toMatch(/interval '1 minute'/);
  });

  it("lets users remove only their own hype", () => {
    expect(migration).toMatch(
      /delete from public\.tournament_listing_hypes h\s+where h\.listing_type = _listing_type\s+and h\.listing_id = _listing_id\s+and h\.user_id = _uid/,
    );
    expect(migration).not.toMatch(
      /grant execute on function public\.add_listing_hype\(text, uuid\) to anon/,
    );
    expect(migration).not.toMatch(
      /grant execute on function public\.remove_listing_hype\(text, uuid\) to anon/,
    );
  });

  it("extends discovery with batch hype counts, viewer state and Most hyped sorting", () => {
    expect(migration).toMatch(
      /drop function if exists public\.public_homepage_discovery\(text, text, text, text, date, date, integer, integer\)/,
    );
    expect(migration).toMatch(/hype_count bigint, viewer_hyped boolean, total_count bigint/);
    expect(migration).toMatch(
      /from public\.tournament_listing_hypes h\s+group by h\.listing_type, h\.listing_id/,
    );
    expect(migration).toMatch(/case when _sort = 'hyped' then e\.hype_count end desc/);
    expect(migration).toMatch(/e\.start_date asc nulls last, e\.name asc/);
    expect(migration).toMatch(/auth\.uid\(\) is not null and h\.user_id = auth\.uid\(\)/);
  });
});
