// Avatar resolution helpers.
//
// Every registered player gets exactly one avatar from the mirrored IP-as-Logo
// pool (`ip-avatars.ts`). Nothing is generated and nobody picks one: the pool
// index is derived from the player's own id, so the same player always resolves
// to the same image, and that slug is persisted on the player row
// (`players.avatar_slug`) when the player is created or first encountered.
//
// Precedence when rendering: a real uploaded photo, then the saved slug, then
// the slug derived from the player id, then the player's initials.

import { IP_AVATARS, type IpAvatar } from "./ip-avatars";

export { IP_AVATARS };
export type { IpAvatar };

const BY_SLUG: ReadonlyMap<string, IpAvatar> = new Map(IP_AVATARS.map((a) => [a.slug, a]));

/** FNV-1a — stable across runtimes, so the assignment never shifts. */
function hash(value: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** The library entry for a stored slug, or null when unknown/unset. */
export function avatarBySlug(slug: string | null | undefined): IpAvatar | null {
  if (!slug) return null;
  return BY_SLUG.get(slug) ?? null;
}

/**
 * The pool entry assigned to a player id. Effectively a random draw (player ids
 * are random UUIDs) that is stable for the lifetime of the player.
 */
export function avatarForPlayerId(playerId: string | null | undefined): IpAvatar | null {
  if (!playerId || IP_AVATARS.length === 0) return null;
  return IP_AVATARS[hash(playerId) % IP_AVATARS.length] ?? null;
}

/** Slug to persist for a player id. */
export function avatarSlugForPlayerId(playerId: string): string | null {
  return avatarForPlayerId(playerId)?.slug ?? null;
}

/**
 * A pool slug that no entry in `usedSlugs` already has, so no two players in
 * the same organization (and therefore the same tournament or event) share a
 * picture. Deterministic per `seed`: the same seed always yields the same
 * free slug for a given used set. Falls back to the plain seeded draw only
 * when every pool entry is taken (more players than pool entries).
 */
export function uniqueAvatarSlug(usedSlugs: ReadonlySet<string>, seed: string): string | null {
  if (IP_AVATARS.length === 0) return null;
  for (let attempt = 0; attempt < IP_AVATARS.length; attempt += 1) {
    const candidate = IP_AVATARS[hash(`${seed}:${attempt}`) % IP_AVATARS.length];
    if (candidate && !usedSlugs.has(candidate.slug)) return candidate.slug;
  }
  return avatarSlugForPlayerId(seed);
}

/** Final image URL for a player, honouring an uploaded photo when present. */
export function playerAvatarSrc({
  playerId,
  avatarSlug,
  photoUrl,
}: {
  playerId?: string | null;
  avatarSlug?: string | null;
  photoUrl?: string | null;
}): string | null {
  if (photoUrl) return photoUrl;
  return (avatarBySlug(avatarSlug) ?? avatarForPlayerId(playerId))?.url ?? null;
}

/** Initials fallback, used when no image is available or an image fails. */
export function playerInitial(name: string | null | undefined): string {
  return (name ?? "").trim().charAt(0).toUpperCase() || "?";
}
