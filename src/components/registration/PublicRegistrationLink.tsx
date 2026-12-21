// Phase 2.6 — shared public registration link control.
//
// Presentation only: the token comes from the registration form row, the URL is
// derived on the client so it always matches the origin the organizer is on.

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { publicRegistrationPath } from "@/lib/registration/public-link";

export interface PublicRegistrationLinkProps {
  token: string | null;
  /** Shown instead of the link when there is no published form yet. */
  emptyHint?: string;
  /** Hides the full URL and shows only the two actions. */
  compact?: boolean;
}

export function PublicRegistrationLink({
  token,
  emptyHint,
  compact = false,
}: PublicRegistrationLinkProps) {
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  if (!token) {
    return (
      <p className="text-muted-foreground type-caption-1">
        {emptyHint ?? "Build and save the registration form to generate its public link."}
      </p>
    );
  }

  const url = `${origin}${publicRegistrationPath(token)}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Registration link copied");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy link");
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {compact ? null : (
        <code
          className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1.5 type-caption-1"
          title={url}
        >
          {url}
        </code>
      )}
      <Button type="button" size="sm" variant="outline" onClick={() => void copy()}>
        {copied ? (
          <Check className="size-4" aria-hidden="true" />
        ) : (
          <Copy className="size-4" aria-hidden="true" />
        )}
        <span className="ml-1.5">Copy link</span>
      </Button>
      <Button type="button" size="sm" variant="outline" asChild>
        <a href={url} target="_blank" rel="noopener noreferrer">
          <ExternalLink className="size-4" aria-hidden="true" />
          <span className="ml-1.5">{compact ? "Open registration" : "Open"}</span>
        </a>
      </Button>
    </div>
  );
}
