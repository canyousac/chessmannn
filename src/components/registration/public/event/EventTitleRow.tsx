// Plain, prominent event title with a share affordance — no card, no hero box.

import { useState } from "react";
import { Check, Share2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

export function EventTitleRow({ title }: { title: string }) {
  const [copied, setCopied] = useState(false);

  const share = async () => {
    if (typeof window === "undefined") return;
    const url = window.location.href;
    const nav = window.navigator as Navigator & {
      share?: (data: { title?: string; url?: string }) => Promise<void>;
    };
    try {
      if (typeof nav.share === "function") {
        await nav.share({ title, url });
        return;
      }
      await nav.clipboard.writeText(url);
      setCopied(true);
      toast.success("Registration link copied");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // A dismissed share sheet or blocked clipboard is not an error state.
    }
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <h1 className="text-text-primary min-w-0 text-[19px] leading-tight font-medium tracking-tight sm:text-2xl">
        {title}
      </h1>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="text-text-secondary size-8 shrink-0"
        aria-label="Share this event"
        onClick={() => void share()}
      >
        {copied ? <Check aria-hidden /> : <Share2 aria-hidden />}
      </Button>
    </div>
  );
}
