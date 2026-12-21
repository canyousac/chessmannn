import { describe, expect, it } from "vitest";
import { assertFideIdAvailable, ExternalIdConflictError } from "@/services/player/players.server";

function client(rows: { id: string; name: string }[], calls: string[] = []) {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "limit"]) {
    b[m] = (...args: unknown[]) => {
      calls.push(`${m}:${JSON.stringify(args)}`);
      return b;
    };
  }
  b.then = (resolve: (v: unknown) => void) => resolve({ data: rows, error: null });
  return { from: () => b } as never;
}

describe("FIDE ID uniqueness per organization", () => {
  it("blocks a FIDE ID already used by another player", async () => {
    await expect(
      assertFideIdAvailable(client([{ id: "p2", name: "Anand" }]), "org", "fide", "5000017"),
    ).rejects.toBeInstanceOf(ExternalIdConflictError);
  });
  it("allows an unused FIDE ID", async () => {
    await expect(
      assertFideIdAvailable(client([]), "org", "fide", "5000017"),
    ).resolves.toBeUndefined();
  });
  it("excludes the player being edited", async () => {
    const calls: string[] = [];
    await assertFideIdAvailable(client([], calls), "org", "fide", "5000017", "p1");
    expect(calls).toContain('neq:["id","p1"]');
  });
  it("skips non-FIDE players and empty IDs", async () => {
    const calls: string[] = [];
    await assertFideIdAvailable(client([{ id: "x", name: "y" }], calls), "org", "generic", "123");
    await assertFideIdAvailable(client([{ id: "x", name: "y" }], calls), "org", "fide", "  ");
    expect(calls).toHaveLength(0);
  });
});
