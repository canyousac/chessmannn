// Archive confirmation surfaces — the non-destructive counterpart of the
// permanent-delete dialogs.
//
// Archive is intentional (an explicit organizer action from the overflow menu,
// never automatic) and reversible: the dialog says exactly that nothing is
// deleted and the record can be restored later. One shared presentation for
// tournaments and events, desktop and mobile (ResponsiveDialog underneath).
//
// Presentation only: the caller owns the mutation, the server re-verifies the
// organizer's permission, and the dialog closes only on success — on failure
// it stays open and the reason is toasted.

import { ConfirmDialog } from "@/components/common/ConfirmDialog";

export interface ArchiveTarget {
  id: string;
  name: string;
}

interface ArchiveDialogProps {
  target: ArchiveTarget | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

function ArchiveDialog({
  kind,
  target,
  busy,
  onCancel,
  onConfirm,
}: ArchiveDialogProps & { kind: "tournament" | "event" }) {
  return (
    <ConfirmDialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      title={`Archive ${kind}?`}
      description={
        <div className="space-y-2">
          <p className="font-semibold text-foreground">{target?.name}</p>
          <p>
            This will hide the {kind} from your active {kind} list. Its data will be kept and can be
            restored later.
          </p>
        </div>
      }
      confirmLabel={`Archive ${kind}`}
      cancelLabel="Cancel"
      closeOnConfirm={false}
      busy={busy}
      onConfirm={onConfirm}
    />
  );
}

export function TournamentArchiveDialog(props: ArchiveDialogProps) {
  return <ArchiveDialog kind="tournament" {...props} />;
}

export function EventArchiveDialog(props: ArchiveDialogProps) {
  return <ArchiveDialog kind="event" {...props} />;
}
