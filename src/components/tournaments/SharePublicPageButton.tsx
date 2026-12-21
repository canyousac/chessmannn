/**
 * Share public page — the single organizer control for public visibility of a
 * tournament or an event. Visibility is an operational action on the detail
 * page, not a lifecycle setting; this component only reads/writes the existing
 * public flag through the caller's mutation and reuses the existing public URL
 * (`/t/<slug>` for tournaments, `/event/<slug>` for events).
 *
 * It is unrelated to registration: enabling the public page never changes
 * registration status.
 */
import { useEffect, useState } from "react";
import { Export } from "@phosphor-icons/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PublicPageQr } from "@/components/tournaments/PublicPageQr";
import { ShareCard } from "@/components/tournaments/ShareCard";
import { ShareLinkEditor } from "@/components/registration/ShareLinkEditor";
import type { ShareSlugEditor } from "@/components/registration/useEditShareSlug";
import { SegmentedTabsList, SegmentedTabsTrigger, Tabs, TabsContent } from "@/components/ui/tabs";
import { absolutePublicUrl } from "@/lib/registration/public-link";
import type { RegistrationFormStatus } from "@/services/registration/registration.types";

interface RegistrationShare {
  path: string;
  status: RegistrationFormStatus;
  onStatusChange?: (next: "closed" | "published") => void;
  pending?: boolean;
  /** False when no form exists yet; the panel then offers to create one. */
  exists?: boolean;
  loading?: boolean;
  /** Where organizers create a new form for this target. */
  createHref?: string;
}

interface Props {
  /** Existing public path of the entity, e.g. `/t/spring-open` or `/event/spring-fest`. */
  publicPath: string;
  /** Used in the copy only. */
  entity?: "tournament" | "event";
  isPublic: boolean;
  /** Persists the new visibility. Rejects on failure; caller toasts the error. */
  onChange: (isPublic: boolean) => Promise<unknown>;
  pending?: boolean;
  /** When supplied, page and registration sharing live behind one segmented control. */
  registration?: RegistrationShare;
  /** Rendered as a plain menu-style row for the mobile actions menu. */
  className?: string;
  /** Lets organizers rename the link name (slug) shared by page and form. */
  linkEdit?: ShareSlugEditor;
}

export function SharePublicPageButton({
  publicPath,
  entity = "tournament",
  isPublic,
  onChange,
  pending,
  registration,
  className,
  linkEdit,
}: Props) {
  const [open, setOpen] = useState(false);
  // Which card is showing the link-name editor, if any.
  const [editing, setEditing] = useState<"page" | "form" | null>(null);
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  const [formCopied, setFormCopied] = useState(false);
  // Local busy flag: the popover must always become usable again, even when the
  // caller forgets to reset its own pending state or the request fails.
  const [busy, setBusy] = useState(false);
  const working = busy || Boolean(pending);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const url = `${origin}${publicPath}`;
  const formUrl = registration
    ? origin
      ? absolutePublicUrl(registration.path)
      : registration.path
    : "";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Link copied");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("We couldn't copy the link. Please copy it manually.");
    }
  };

  const apply = async (next: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await onChange(next);
      if (!next) setOpen(false);
    } catch {
      // The caller surfaces the error; the control stays usable.
    } finally {
      setBusy(false);
    }
  };

  const copyForm = async () => {
    if (!registration) return;
    try {
      await navigator.clipboard.writeText(absolutePublicUrl(registration.path));
      setFormCopied(true);
      toast.success("Registration link copied");
      setTimeout(() => setFormCopied(false), 1500);
    } catch {
      toast.error("We couldn't copy the link. Please copy it manually.");
    }
  };

  function linkEditor(target: "page" | "form") {
    if (!linkEdit) return undefined;
    const tournament = linkEdit.kind === "tournament";
    return (
      <ShareLinkEditor
        prefix={
          target === "page"
            ? tournament
              ? "/t/"
              : "/event/"
            : tournament
              ? "/t/"
              : "/register/event/"
        }
        suffix={target === "form" && tournament ? "/register" : ""}
        initialSlug={linkEdit.slug}
        entity={linkEdit.kind}
        onSave={linkEdit.save}
        onDone={() => setEditing(null)}
      />
    );
  }

  const pagePanel = isPublic ? (
    <ShareCard
      title="Public page"
      subtitle={`Your ${entity} is public.`}
      url={url}
      copied={copied}
      onCopy={() => void copy()}
      openHref={url}
      openLabel="Open public page"
      onEditUrl={linkEdit ? () => setEditing("page") : undefined}
      urlSlot={editing === "page" ? linkEditor("page") : undefined}
      qr={
        origin ? (
          <PublicPageQr
            variant="panel"
            url={url}
            entity={entity}
            fileName={publicPath.split("/").filter(Boolean).pop() ?? entity}
          />
        ) : null
      }
      footer={{
        label: working ? "Working…" : "Take public page offline",
        disabled: working,
        onClick: () => void apply(false),
      }}
    />
  ) : (
    <div className="space-y-4 rounded-[24px] border border-border/60 bg-surface-0/70 p-5 shadow-xl backdrop-blur-2xl">
      <div>
        <div className="type-subheadline font-medium">Public page</div>
        <p className="type-caption-1 text-muted-foreground">
          This {entity} is offline. Make it available to anyone with the public link.
        </p>
      </div>
      <Button
        type="button"
        size="sm"
        className="w-full"
        disabled={working}
        onClick={() => void apply(true)}
      >
        {working ? "Enabling…" : "Enable public page"}
      </Button>
    </div>
  );

  const formPanel = registration ? (
    registration.loading ? (
      <p className="rounded-[24px] border border-border/60 bg-surface-0/70 p-5 type-caption-1 text-muted-foreground shadow-xl backdrop-blur-2xl">
        Loading registration form…
      </p>
    ) : registration.exists === false ? (
      <div className="space-y-4 rounded-[24px] border border-border/60 bg-surface-0/70 p-5 shadow-xl backdrop-blur-2xl">
        <div>
          <div className="type-subheadline font-medium">Registration form</div>
          <p className="type-caption-1 text-muted-foreground">
            No registration form has been created for this {entity} yet.
          </p>
        </div>
        {registration.createHref ? (
          <Button type="button" size="sm" className="w-full" asChild>
            <a href={registration.createHref}>Create new registration form</a>
          </Button>
        ) : null}
      </div>
    ) : (
      <ShareCard
        title="Registration form"
        subtitle={
          registration.status === "closed"
            ? "Registrations are closed, but this page remains available."
            : registration.status === "published"
              ? "Registrations are open."
              : "Publish this form before accepting registrations."
        }
        url={formUrl}
        copied={formCopied}
        onCopy={() => void copyForm()}
        openHref={registration.path}
        openLabel="Open public form"
        onEditUrl={linkEdit ? () => setEditing("form") : undefined}
        urlSlot={editing === "form" ? linkEditor("form") : undefined}
        qr={
          origin ? (
            <PublicPageQr
              variant="panel"
              url={formUrl}
              entity="registration form"
              fileName={`${registration.path.split("/").filter(Boolean).pop() ?? "registration"}-registration`}
            />
          ) : null
        }
        footer={
          registration.status !== "draft" && registration.onStatusChange
            ? {
                label: registration.pending
                  ? "Working…"
                  : registration.status === "closed"
                    ? "Reopen registrations"
                    : "Close registrations",
                disabled: registration.pending,
                onClick: () =>
                  registration.onStatusChange?.(
                    registration.status === "closed" ? "published" : "closed",
                  ),
              }
            : undefined
        }
      />
    )
  ) : null;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setEditing(null);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          data-tour="share-public-page"
          variant="outline"
          className={className ?? "h-8 gap-1.5 px-2.5 type-caption-1"}
          type="button"
        >
          <Export className="size-[1.125rem]!" weight="duotone" aria-hidden="true" />
          Share
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[320px] border-none bg-transparent p-0 shadow-none">
        {registration ? (
          <Tabs defaultValue="page" onValueChange={() => setEditing(null)}>
            <SegmentedTabsList className="grid w-full grid-cols-2 bg-card shadow-[0_6px_20px_color-mix(in_oklab,var(--primary)_30%,transparent)]">
              <SegmentedTabsTrigger
                value="page"
                className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground dark:data-[state=active]:bg-primary"
              >
                Public page
              </SegmentedTabsTrigger>
              <SegmentedTabsTrigger
                value="form"
                className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground dark:data-[state=active]:bg-primary"
              >
                Registration form
              </SegmentedTabsTrigger>
            </SegmentedTabsList>
            <TabsContent value="page" className="mt-3">
              {pagePanel}
            </TabsContent>
            <TabsContent value="form" className="mt-3">
              {formPanel}
            </TabsContent>
          </Tabs>
        ) : (
          pagePanel
        )}
      </PopoverContent>
    </Popover>
  );
}
