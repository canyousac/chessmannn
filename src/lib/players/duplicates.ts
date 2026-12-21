// Pure, client-side "possible duplicate" detection for the Players page.
//
// This derives groups from the already-fetched roster only — no schema change,
// no backend field, no fabricated data. Two players are flagged when they share
// a normalized name, a phone number, or an email address.

export interface DuplicateCandidate {
  id: string;
  name: string;
  rating: number;
  phone?: string | null;
  email?: string | null;
}

export interface DuplicateGroup {
  /** Stable key for rendering. */
  key: string;
  /** Human-readable reason, e.g. `Similar name "gukesh"`. */
  reason: string;
  members: readonly DuplicateCandidate[];
}

function normName(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function digits(value: string | null | undefined): string {
  return (value ?? "").replace(/\D+/g, "");
}

/** Groups a roster into possible-duplicate clusters (2+ members each). */
export function findDuplicateGroups(
  players: readonly DuplicateCandidate[],
): readonly DuplicateGroup[] {
  const buckets = new Map<string, { reason: string; members: DuplicateCandidate[] }>();

  const push = (key: string, reason: string, player: DuplicateCandidate) => {
    const bucket = buckets.get(key);
    if (bucket) {
      if (!bucket.members.some((m) => m.id === player.id)) bucket.members.push(player);
    } else {
      buckets.set(key, { reason, members: [player] });
    }
  };

  for (const player of players) {
    const name = normName(player.name);
    if (name !== "") push(`name:${name}`, `Similar name "${player.name.trim()}"`, player);

    const phone = digits(player.phone);
    if (phone.length >= 7)
      push(`phone:${phone}`, `Same phone number ${player.phone ?? ""}`, player);

    const email = (player.email ?? "").trim().toLowerCase();
    if (email !== "") push(`email:${email}`, `Same email ${email}`, player);
  }

  const groups: DuplicateGroup[] = [];
  const seen = new Set<string>();
  for (const [key, bucket] of buckets) {
    if (bucket.members.length < 2) continue;
    const signature = bucket.members
      .map((m) => m.id)
      .sort()
      .join("|");
    if (seen.has(signature)) continue;
    seen.add(signature);
    groups.push({ key, reason: bucket.reason, members: bucket.members });
  }
  return groups;
}

/** Ids that appear in at least one duplicate group. */
export function duplicateIds(groups: readonly DuplicateGroup[]): ReadonlySet<string> {
  const out = new Set<string>();
  for (const group of groups) for (const member of group.members) out.add(member.id);
  return out;
}

/** Number of players involved in duplicate groups. */
export function duplicateCount(groups: readonly DuplicateGroup[]): number {
  return duplicateIds(groups).size;
}
