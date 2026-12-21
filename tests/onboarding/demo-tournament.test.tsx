// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createDemoQueryClient } from "@/components/onboarding/DemoQueryProvider";
import {
  DEMO_READ_ONLY_MESSAGE,
  DEMO_TOURNAMENT_ID,
  DEMO_TOURNAMENT_SLUG,
  demoEnrollments,
  demoRounds,
  demoSnapshot,
} from "@/lib/onboarding/demo-tournament";
import { slugSchema } from "@/services/tournament/tournaments.schema";
import { loadPublicTournamentBySlug } from "@/services/public/loadPublicTournament.server";

describe("onboarding demo tournament", () => {
  it("is internally consistent: pairings and standings use enrolled players", () => {
    const ids = new Set(demoEnrollments().map((e) => e.player_id));
    for (const r of demoRounds())
      for (const p of r.pairings) {
        expect(ids.has(p.white_player_id!)).toBe(true);
        expect(ids.has(p.black_player_id!)).toBe(true);
      }
    const rows = demoSnapshot().standings.rows;
    expect(rows).toHaveLength(8);
    expect(rows.every((r) => ids.has(r.player_id))).toBe(true);
  });

  it("serves reads from demo data and rejects every mutation", async () => {
    const qc = createDemoQueryClient();
    const t = await qc.fetchQuery({
      queryKey: ["tournament", DEMO_TOURNAMENT_SLUG],
      queryFn: () => {
        throw new Error("real read must not run");
      },
    });
    expect((t as { id: string }).id).toBe(DEMO_TOURNAMENT_ID);
    let called = false;
    const m = qc.getMutationCache().build(qc, {
      mutationFn: async () => {
        called = true;
      },
    });
    await expect(m.execute(undefined)).rejects.toThrow(DEMO_READ_ONLY_MESSAGE);
    expect(called).toBe(false);
  });

  it("public route loads the demo without touching the database", async () => {
    const r = await loadPublicTournamentBySlug(DEMO_TOURNAMENT_SLUG);
    expect(r.state).toBe("online");
  });

  it("reserves the demo slug for real tournaments", () => {
    expect(slugSchema.safeParse(DEMO_TOURNAMENT_SLUG).success).toBe(false);
  });
});
