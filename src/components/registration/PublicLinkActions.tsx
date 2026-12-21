// Shared public-registration link actions (copy · share · open).
//
// Single implementation used by the Event header and the Registration Center
// header. Presentation only: the caller supplies the participant-facing path,
// the absolute URL is derived from the current origin so it is correct on
// localhost, previews, staging, production and custom domains.

import { useState } from "react";
import { Check, ExternalLink, Link2, Share2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { absolutePublicUrl } from "@/lib/registration/public-link";

export interface PublicLinkActionsProps {
  /** Participant-facing registration path, e.g. /register/<token>. */
  path: string;
  /** Shown in the native share sheet when available. */
  shareTitle?: string;
  /** Render as dropdown menu items instead of a button row. */
  asMenuItems?: boolean;
}

export function PublicLinkActions({
  path,
  shareTitle,
  asMenuItems = false,
}: PublicLinkActionsProps) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    const url = absolutePublicUrl(path);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Registration link copied");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy link");
    }
  };

  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const share = async () => {
    try {
      await navigator.share({
        title: shareTitle ?? "Registration",
        url: absolutePublicUrl(path),
      });
    } catch {
      /* user dismissed the share sheet — nothing to report */
    }
  };

  if (asMenuItems) {
    return (
      <>
        <DropdownMenuItem onSelect={() => void copy()}>
          {copied ? (
            <Check className="mr-2 size-4" aria-hidden="true" />
          ) : (
            <Link2 className="mr-2 size-4" aria-hidden="true" />
          )}
          {copied ? "Copied" : "Copy registration link"}
        </DropdownMenuItem>
        {canShare ? (
          <DropdownMenuItem onSelect={() => void share()}>
            <Share2 className="mr-2 size-4" aria-hidden="true" />
            Share
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem asChild>
          <a href={path} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="mr-2 size-4" aria-hidden="true" />
            Open registration page
          </a>
        </DropdownMenuItem>
      </>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" onClick={() => void copy()}>
        {copied ? (
          <Check className="size-4" aria-hidden="true" />
        ) : (
          <Link2 className="size-4" aria-hidden="true" />
        )}
        <span className="ml-1.5">{copied ? "Copied" : "Copy registration link"}</span>
      </Button>
      {canShare ? (
        <Button type="button" size="sm" variant="outline" onClick={() => void share()}>
          <Share2 className="size-4" aria-hidden="true" />
          <span className="ml-1.5">Share</span>
        </Button>
      ) : null}
      <Button size="sm" variant="outline" asChild>
        <a href={path} target="_blank" rel="noopener noreferrer">
          <ExternalLink className="size-4" aria-hidden="true" />
          <span className="ml-1.5">Open registration page</span>
        </a>
      </Button>
    </div>
  );
}
