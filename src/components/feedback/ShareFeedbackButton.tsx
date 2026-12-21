// Share feedback — organizer control for the public feedback link and QR.
// Reuses the tournament/event ShareCard + PublicPageQr so every share surface
// looks and behaves the same. The link names the event or tournament
// (`/event/<slug>/feedback`, `/t/<slug>/feedback`); availability is still
// decided by the public RPCs.

import { useEffect, useState } from "react";
import { Export } from "@phosphor-icons/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PublicPageQr } from "@/components/tournaments/PublicPageQr";
import { ShareCard } from "@/components/tournaments/ShareCard";
import { publicFeedbackPath } from "@/lib/registration/public-link";

interface Props {
  /** The event or standalone tournament the form belongs to. */
  target: { kind: "event" | "tournament"; slug: string };
  status: "draft" | "published" | "closed" | string;
  /** Not-yet-finished targets keep the link closed to participants. */
  availabilityHint?: string | null;
  pending?: boolean;
  onToggleStatus?: () => void;
}

export function ShareFeedbackButton({
  target,
  status,
  availabilityHint,
  pending,
  onToggleStatus,
}: Props) {
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const path = publicFeedbackPath(target.kind, target.slug);
  const url = `${origin}${path}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Feedback link copied");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("We couldn't copy the link. Please copy it manually.");
    }
  };

  const subtitle =
    status === "closed"
      ? "This form is closed. Reopen it to accept responses."
      : (availabilityHint ?? "Participants can open this link to share feedback.");

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" className="h-8 gap-1.5 px-2.5 type-caption-1" type="button">
          <Export className="size-[1.125rem]!" weight="duotone" aria-hidden="true" />
          Share
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[320px] border-none bg-transparent p-0 shadow-none">
        <ShareCard
          title="Feedback form"
          subtitle={subtitle}
          url={url}
          copied={copied}
          onCopy={() => void copy()}
          openHref={path}
          openLabel="Open feedback form"
          qr={
            origin ? (
              <PublicPageQr
                variant="panel"
                url={url}
                entity="feedback form"
                fileName={`${target.slug}-feedback`}
              />
            ) : null
          }
          footer={
            onToggleStatus && status !== "draft"
              ? {
                  label: pending ? "Working…" : status === "closed" ? "Reopen form" : "Close form",
                  disabled: pending,
                  onClick: onToggleStatus,
                }
              : undefined
          }
        />
      </PopoverContent>
    </Popover>
  );
}
