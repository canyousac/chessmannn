// Deterministic club avatar. Seeded by the stable club id so renames never
// change it; rendered locally as SVG (no network, no storage).
import Avatar from "boring-avatars";
import { cn } from "@/lib/utils";

import { CLUB_AVATAR_COLORS, CLUB_AVATAR_VARIANT } from "./club-avatar-config";

export function ClubAvatar({
  clubId,
  name,
  size = 36,
  className,
}: {
  clubId: string | null | undefined;
  name: string;
  size?: number;
  className?: string;
}) {
  const label = `Avatar for ${name}`;
  if (!clubId) {
    return (
      <span
        role="img"
        aria-label={label}
        style={{ width: size, height: size }}
        className={cn(
          "bg-surface-2 text-text-secondary grid shrink-0 place-items-center rounded-full type-caption-1 font-semibold uppercase",
          className,
        )}
      >
        {name.trim().charAt(0) || "C"}
      </span>
    );
  }
  return (
    <span
      role="img"
      aria-label={label}
      data-seed={clubId}
      data-variant={CLUB_AVATAR_VARIANT}
      style={{ width: size, height: size }}
      className={cn("inline-block shrink-0 overflow-hidden rounded-full", className)}
    >
      <Avatar name={clubId} variant={CLUB_AVATAR_VARIANT} colors={CLUB_AVATAR_COLORS} size={size} />
    </span>
  );
}
