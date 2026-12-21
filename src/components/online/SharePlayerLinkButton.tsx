/**
 * Share player link — organizer control for the ChessManager front door of an
 * online tournament (`/tournaments/<slug>/play`). Distinct from "Share public
 * page", which stays the public viewing/standings URL.
 */
import { useEffect, useState } from "react";
import { Check, Copy, Users } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { playerTournamentPath } from "@/lib/online/player-link";

export function SharePlayerLinkButton({ slug }: { slug: string }) {
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => setOrigin(window.location.origin), []);
  const url = `${origin}${playerTournamentPath(slug)}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Player link copied");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("We couldn't copy the link. Please copy it manually.");
    }
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline" type="button">
          <Users className="size-4" aria-hidden="true" />
          <span className="ml-1.5">Share player link</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(20rem,calc(100vw-2rem))] space-y-3 p-4">
        <div>
          <div className="type-subheadline font-medium">Player link</div>
          <p className="type-caption-1 text-muted-foreground">
            Players open this link to sign in, connect Lichess and join from ChessManager. Use
            "Share public page" for public viewing and standings.
          </p>
        </div>
        <code className="block truncate rounded bg-muted px-2 py-1.5 type-caption-1" title={url}>
          {url}
        </code>
        <Button type="button" size="sm" className="w-full" onClick={() => void copy()}>
          {copied ? (
            <Check className="size-4" aria-hidden="true" />
          ) : (
            <Copy className="size-4" aria-hidden="true" />
          )}
          <span className="ml-1.5">{copied ? "Copied" : "Copy player link"}</span>
        </Button>
      </PopoverContent>
    </Popover>
  );
}
