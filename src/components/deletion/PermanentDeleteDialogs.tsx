// One typed-DELETE confirmation per record type, shared by every entry point
// (desktop lists, detail pages, mobile cards). Each wrapper resolves the real
// dependency counts for the target record while the single shared
// PermanentDeleteDialog presents only the concise user-facing consequence.
//
// The wrappers own the internal counts read only; the calling screen still
// owns the mutation, its loading state and its toasts.

import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { PermanentDeleteDialog } from "@/components/common/PermanentDeleteDialog";
import { getTournamentDeletionImpact } from "@/services/tournament/tournaments.functions";
import { getEventDeletionImpact } from "@/services/events/events.functions";
import { getRegistrationFormDeletionImpact } from "@/services/registration/registrationForms.functions";

interface Target {
  id: string;
  name: string;
}

interface WrapperProps {
  /** Non-null opens the dialog; the screen clears it to close. */
  target: Target | null;
  onCancel: () => void;
  busy: boolean;
  onConfirm: (confirmation: string) => void;
}

export function TournamentPermanentDeleteDialog({
  target,
  onCancel,
  busy,
  onConfirm,
}: WrapperProps) {
  const impactFn = useServerFn(getTournamentDeletionImpact);
  useQuery({
    queryKey: ["deletion-impact", "tournament", target?.id],
    queryFn: () => {
      if (!target) throw new Error("No tournament selected");
      return impactFn({ data: { id: target.id } });
    },
    enabled: target !== null,
  });
  return (
    <PermanentDeleteDialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      title="Delete tournament?"
      targetName={target?.name ?? ""}
      description="This will permanently delete this tournament and all of it's data."
      confirmLabel="Delete tournament"
      busy={busy}
      onConfirm={onConfirm}
    />
  );
}

export function EventPermanentDeleteDialog({ target, onCancel, busy, onConfirm }: WrapperProps) {
  const impactFn = useServerFn(getEventDeletionImpact);
  useQuery({
    queryKey: ["deletion-impact", "event", target?.id],
    queryFn: () => {
      if (!target) throw new Error("No event selected");
      return impactFn({ data: { id: target.id } });
    },
    enabled: target !== null,
  });
  return (
    <PermanentDeleteDialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      title="Delete event?"
      targetName={target?.name ?? ""}
      description="This will permanently delete this event, its tournaments, and all data belonging to them."
      confirmLabel="Delete event"
      busy={busy}
      onConfirm={onConfirm}
    />
  );
}

export function RegistrationPermanentDeleteDialog({
  target,
  onCancel,
  busy,
  onConfirm,
}: WrapperProps) {
  const impactFn = useServerFn(getRegistrationFormDeletionImpact);
  useQuery({
    queryKey: ["deletion-impact", "registration-form", target?.id],
    queryFn: () => {
      if (!target) throw new Error("No registration selected");
      return impactFn({ data: { form_id: target.id } });
    },
    enabled: target !== null,
  });
  return (
    <PermanentDeleteDialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      title="Delete registration?"
      targetName={target?.name ?? ""}
      description="This will permanently delete this registration and its submitted data."
      confirmLabel="Delete registration"
      busy={busy}
      onConfirm={onConfirm}
    />
  );
}
