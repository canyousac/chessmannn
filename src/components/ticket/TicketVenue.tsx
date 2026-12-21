// Venue card for the ticket stub. The maps button hides itself gracefully when
// no maps URL is available, so a venue with only a name still looks finished.

import { ExternalLink, MapPin } from "lucide-react";

import { cn } from "@/lib/utils";

export interface TicketVenueProps {
  name: string;
  address?: string | null;
  mapsUrl?: string | null;
  className?: string;
}

export function TicketVenue({ name, address, mapsUrl, className }: TicketVenueProps) {
  return (
    <div
      className={cn("bg-muted/40 border-border/60 flex gap-3 rounded-2xl border p-3", className)}
    >
      <span
        aria-hidden="true"
        className="bg-background/70 text-foreground grid size-9 shrink-0 place-items-center rounded-xl"
      >
        <MapPin className="size-4" />
      </span>
      <div className="min-w-0 space-y-0.5">
        <p className="truncate text-sm font-semibold">{name}</p>
        {address ? (
          <p className="text-muted-foreground line-clamp-2 text-xs break-words">{address}</p>
        ) : null}
        {mapsUrl ? (
          <a
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary inline-flex items-center gap-1 text-xs font-medium underline-offset-4 hover:underline"
          >
            Open in Google Maps
            <ExternalLink aria-hidden="true" className="size-3" />
          </a>
        ) : null}
      </div>
    </div>
  );
}
