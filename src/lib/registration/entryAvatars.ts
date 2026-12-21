import { avatarBySlug, avatarForPlayerId, uniqueAvatarSlug } from "@/lib/avatars/player-avatar";

type AvatarEntry = {
  id: string;
  player_id?: string | null;
  avatar_slug?: string | null;
  parent?: { id: string; player_id?: string | null; avatar_slug?: string | null } | null;
};

/** Preview assignments are read-only; saved player pictures always win. */
export function entryAvatarSlugs(entries: readonly AvatarEntry[]): Map<string, string | null> {
  const saved = (row: AvatarEntry) =>
    (
      avatarBySlug(row.avatar_slug ?? row.parent?.avatar_slug) ??
      avatarForPlayerId(row.player_id ?? row.parent?.player_id)
    )?.slug ?? null;
  const used = new Set(
    entries.flatMap((row) => {
      const slug = saved(row);
      return slug ? [slug] : [];
    }),
  );
  const result = new Map<string, string | null>();
  const previews = new Map<string, string | null>();
  for (const row of [...entries].sort((a, b) => a.id.localeCompare(b.id))) {
    const key = row.player_id ?? row.parent?.player_id ?? row.parent?.id ?? row.id;
    const slug = saved(row) ?? previews.get(key) ?? uniqueAvatarSlug(used, key);
    if (slug) used.add(slug);
    previews.set(key, slug);
    result.set(row.id, slug);
  }
  return result;
}
