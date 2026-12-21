// Shared organizer control for a public registration form. It keeps link,
// QR, download, and the existing close/reopen mutation in one place.

import { useEffect, useState } from "react";
import { Export } from "@phosphor-icons/react";
import { toast } from "sonner";

import { ShareLinkEditor } from "@/components/registration/ShareLinkEditor";
import type { ShareSlugEditor } from "@/components/registration/useEditShareSlug";
import { PublicPageQr } from "@/components/tournaments/PublicPageQr";
import { ShareCard } from "@/components/tournaments/ShareCard";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { absolutePublicUrl } from "@/lib/registration/public-link";
import type { RegistrationFormStatus } from "@/services/registration/registration.types";

interface Props {
  path: string;
  status: RegistrationFormStatus;
  onStatusChange?: (next: "closed" | "published") => void;
  pending?: boolean;
  className?: string;
  label?: string;
  /** Lets organizers rename the tournament/event link name from the card. */
  linkEdit?: ShareSlugEditor;
}

export function SharePublicFormButton({
  path,
  status,
  onStatusChange,
  pending = false,
  className,
  label = "Share public form",
  linkEdit,
}: Props) {
  const [originReady, setOriginReady] = useState(false);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);

  useEffect(() => setOriginReady(true), []);

  const url = originReady ? absolutePublicUrl(path) : path;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(absolutePublicUrl(path));
      setCopied(true);
      toast.success("Registration link copied");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("We couldn't copy the link. Please copy it manually.");
    }
  };

  return (
    <Popover onOpenChange={(open) => (open ? null : setEditing(false))}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="Share public form"
          className={className ?? "h-8 gap-1.5 px-2.5 type-caption-1"}
        >
          <Export className="size-[1.125rem]!" weight="duotone" aria-hidden="true" />
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[320px] border-none bg-transparent p-0 shadow-none">
        <ShareCard
          title="Registration form"
          subtitle={
            status === "closed"
              ? "Registrations are closed, but this page remains available."
              : status === "published"
                ? "Registrations are open."
                : "Publish this form before accepting registrations."
          }
          url={url}
          copied={copied}
          onCopy={() => void copy()}
          openHref={path}
          openLabel="Open public form"
          onEditUrl={linkEdit ? () => setEditing(true) : undefined}
          urlSlot={
            linkEdit && editing ? (
              <ShareLinkEditor
                prefix={linkEdit.kind === "tournament" ? "/t/" : "/register/event/"}
                suffix={linkEdit.kind === "tournament" ? "/register" : ""}
                initialSlug={linkEdit.slug}
                entity={linkEdit.kind}
                onSave={linkEdit.save}
                onDone={() => setEditing(false)}
              />
            ) : undefined
          }
          qr={
            originReady ? (
              <PublicPageQr
                variant="panel"
                url={url}
                entity="registration form"
                fileName={`${path.split("/").filter(Boolean).pop() ?? "registration"}-registration`}
              />
            ) : null
          }
          footer={
            status !== "draft" && onStatusChange
              ? {
                  label: pending
                    ? "Working…"
                    : status === "closed"
                      ? "Reopen registrations"
                      : "Close registrations",
                  disabled: pending,
                  onClick: () => onStatusChange(status === "closed" ? "published" : "closed"),
                }
              : undefined
          }
        />
      </PopoverContent>
    </Popover>
  );
}
