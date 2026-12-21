import { describe, expect, it } from "vitest";
import { entryAvatarSlugs } from "@/lib/registration/entryAvatars";
import { avatarBySlug } from "@/lib/avatars/player-avatar";

describe("Entries avatar assignments", () => {
  it("preserves saved player avatars, including linked parent players", () => {
    const result = entryAvatarSlugs([
      { id: "entry", player_id: "player", avatar_slug: "horse" },
      { id: "child", parent: { id: "parent", player_id: "other", avatar_slug: "alpaca" } },
    ]);
    expect(result.get("entry")).toBe("horse");
    expect(result.get("child")).toBe("alpaca");
  });
  it("gives unlinked pending entries stable unused library pictures without mutating them", () => {
    const entries = [
      { id: "pending-a" },
      { id: "approved", avatar_slug: "horse" },
      { id: "pending-b" },
    ];
    const before = JSON.stringify(entries);
    const result = entryAvatarSlugs(entries);
    expect(avatarBySlug(result.get("pending-a"))).not.toBeNull();
    expect(avatarBySlug(result.get("pending-b"))).not.toBeNull();
    expect(new Set(result.values()).size).toBe(3);
    expect(entryAvatarSlugs([...entries].reverse())).toEqual(result);
    expect(JSON.stringify(entries)).toBe(before);
  });
  it("keeps one saved picture for repeated entries belonging to the same player", () => {
    const result = entryAvatarSlugs([
      { id: "a", player_id: "player", avatar_slug: "horse" },
      { id: "b", player_id: "player", avatar_slug: "horse" },
    ]);
    expect([...result.values()]).toEqual(["horse", "horse"]);
  });
});
