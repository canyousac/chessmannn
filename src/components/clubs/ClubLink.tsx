import { ClubAvatar } from "@/components/clubs/ClubAvatar";
// Shared, read-only club affiliation cell. Renders the club name as a link to
// the existing club detail route when the player has a club, otherwise the
// standard "—" placeholder with no interactive affordance.

import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";

export function ClubLink({
  clubId,
  clubName,
  className,
}: {
  clubId?: string | null;
  clubName?: string | null;
  className?: string;
}) {
  if (!clubId || !clubName) {
    return <span className={cn("text-text-muted", className)}>—</span>;
  }
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <ClubAvatar clubId={clubId} name={clubName} size={20} />
      <Link
        to="/clubs/$id"
        params={{ id: clubId }}
        title={clubName}
        className={cn(
          "truncate rounded underline-offset-4 hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          className,
        )}
      >
        {clubName}
      </Link>
    </span>
  );
}
