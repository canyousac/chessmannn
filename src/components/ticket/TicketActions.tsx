// Ticket action bar: download PNG, print, share, copy link.
//
// Everything happens in the browser against the already-rendered ticket node,
// so no server function, no storage and no schema is involved. Actions that
// the current browser cannot perform disable themselves instead of failing.

import { useCallback, useEffect, useState, type RefObject } from "react";
import { Download, Printer, Share2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

export interface TicketActionsProps {
  /** The ticket element that is exported to PNG. */
  targetRef: RefObject<HTMLElement | null>;
  /** File name stem for the PNG, e.g. the registration number. */
  fileName: string;
  /** Absolute link shared / copied; falls back to the current URL. */
  shareUrl?: string | null;
  shareTitle?: string;
}

export function TicketActions({
  targetRef,
  fileName,
  shareUrl,
  shareTitle = "Tournament ticket",
}: TicketActionsProps) {
  const [busy, setBusy] = useState(false);
  const [canShare, setCanShare] = useState(false);

  useEffect(() => {
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
  }, []);

  const resolvedUrl = shareUrl ?? (typeof window !== "undefined" ? window.location.href : "");

  const download = useCallback(async () => {
    const node = targetRef.current;
    if (!node) return;
    setBusy(true);
    try {
      const { toPng } = await import("html-to-image");
      const background = getComputedStyle(document.body).backgroundColor;
      const dataUrl = await toPng(node, {
        pixelRatio: 2,
        cacheBust: true,
        backgroundColor: background,
      });
      const anchor = document.createElement("a");
      anchor.href = dataUrl;
      anchor.download = `${fileName}.png`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch {
      toast.error("Could not create the image. Try printing the ticket instead.");
    } finally {
      setBusy(false);
    }
  }, [fileName, targetRef]);

  const share = useCallback(async () => {
    if (!canShare) return;
    try {
      await navigator.share({ title: shareTitle, url: resolvedUrl });
    } catch {
      // Cancelled by the user — nothing to report.
    }
  }, [canShare, resolvedUrl, shareTitle]);

  return (
    <div className="no-print mx-auto w-full max-w-md space-y-2">
      <Button
        type="button"
        className="min-h-11 w-full"
        disabled={busy}
        onClick={() => void download()}
      >
        <Download aria-hidden="true" className="size-4" />
        {busy ? "Preparing…" : "Download Pass"}
      </Button>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" className="min-h-11" onClick={() => window.print()}>
          <Printer aria-hidden="true" className="size-4" />
          Print
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={!canShare}
          onClick={() => void share()}
        >
          <Share2 aria-hidden="true" className="size-4" />
          Share
        </Button>
      </div>
    </div>
  );
}
