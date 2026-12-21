import { StatusBadge } from "@/components/common/StatusBadge";
import { cn } from "@/lib/utils";

/**
 * Shared compact status chip used across events and tournaments.
 * Thin wrapper over StatusBadge so tournament-domain colours resolve from the
 * one shared mapping; the pill shape is kept for existing surfaces.
 */
export function StatusPill({ status, className }: { status: string; className?: string }) {
  return (
    <StatusBadge
      domain="tournament"
      status={status}
      label={status}
      className={cn("rounded-full px-2.5 type-caption-1 capitalize", className)}
    />
  );
}
