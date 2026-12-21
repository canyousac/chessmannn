// Player avatar used across every registered-player surface. Renders the
// player's uploaded photo when one exists, otherwise the IP-as-Logo avatar
// assigned to that player, otherwise their initial.

import { useState } from "react";
import { cn } from "@/lib/utils";
import { playerAvatarSrc, playerInitial } from "@/lib/avatars/player-avatar";

export function PlayerAvatar({
  name,
  playerId,
  avatarSlug,
  photoUrl,
  className,
}: {
  name: string;
  /** Registered player id — the avatar assignment is derived from it. */
  playerId?: string | null;
  /** Persisted avatar slug (`players.avatar_slug`), when loaded. */
  avatarSlug?: string | null;
  /** Real uploaded profile photo; takes precedence over the assigned avatar. */
  photoUrl?: string | null;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = playerAvatarSrc({ playerId, avatarSlug, photoUrl });

  return (
    <span
      aria-hidden="true"
      className={cn(
        "bg-muted text-muted-foreground grid size-8 shrink-0 place-items-center overflow-hidden rounded-full type-caption-1 font-semibold uppercase",
        className,
      )}
    >
      {src && !failed ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        playerInitial(name)
      )}
    </span>
  );
}
