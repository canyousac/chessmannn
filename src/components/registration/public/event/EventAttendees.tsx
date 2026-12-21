// Overlapping strip of the same assigned player avatars shown in Players.

import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import type { PublicAttendees } from "@/services/registration/publicAttendees.functions";

export function EventAttendees({ attendees }: { attendees?: PublicAttendees | null }) {
  if (!attendees || attendees.total === 0) return null;
  const extra = attendees.total - attendees.people.length;

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold text-foreground">Event Attendees</p>
      <div className="flex w-fit items-center gap-3 rounded-full border border-border bg-muted/60 py-1.5 pr-4 pl-2">
        <div className="flex -space-x-2.5">
          {attendees.people.map((p, i) => (
            <span
              key={p.id}
              title={p.name}
              aria-label={p.name}
              style={{ zIndex: attendees.people.length - i }}
              className="relative rounded-full"
            >
              <PlayerAvatar
                name={p.name}
                photoUrl={p.avatarUrl}
                className="h-10 w-10 border-2 border-card bg-card"
              />
            </span>
          ))}
        </div>
        <span className="text-sm font-medium text-muted-foreground">
          {extra > 0 ? `+${extra} going` : `${attendees.total} going`}
        </span>
      </div>
    </div>
  );
}
