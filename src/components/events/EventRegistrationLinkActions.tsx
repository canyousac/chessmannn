// Admin event page: the organizer's source for the shareable EVENT registration
// URL, including the form's real publish/close lifecycle.

import { SharePublicPageButton } from "@/components/tournaments/SharePublicPageButton";
import { useRegistrationFormEditor } from "@/components/registration/center/useRegistrationFormEditor";
import { useEditShareSlug } from "@/components/registration/useEditShareSlug";
import { eventRegistrationPath, publicEventPath } from "@/lib/registration/public-link";

export interface EventRegistrationLinkActionsProps {
  eventId: string;
  slug: string;
  eventName?: string;
  isPublic: boolean;
  onPublicChange: (isPublic: boolean) => Promise<unknown>;
  publicPending?: boolean;
}

export function EventRegistrationLinkActions({
  eventId,
  slug,
  eventName,
  isPublic,
  onPublicChange,
  publicPending,
}: EventRegistrationLinkActionsProps) {
  const editor = useRegistrationFormEditor({ eventId }, eventName);
  // The event page URL uses the id, so a renamed slug needs no navigation.
  const linkEdit = useEditShareSlug({ kind: "event", id: eventId, slug });

  return (
    <SharePublicPageButton
      publicPath={publicEventPath(slug)}
      entity="event"
      isPublic={isPublic}
      onChange={onPublicChange}
      pending={publicPending}
      linkEdit={linkEdit}
      registration={{
        path: eventRegistrationPath(slug),
        status: editor.status,
        onStatusChange: editor.setFormStatus,
        pending: editor.togglingStatus,
        exists: editor.hasForm,
        loading: editor.loading,
        createHref: `/registrations/new?eventId=${encodeURIComponent(eventId)}`,
      }}
    />
  );
}
