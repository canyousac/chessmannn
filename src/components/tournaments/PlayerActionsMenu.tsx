import { useState } from "react";
import { MoreVertical, Pencil, UserMinus, UserPlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { RowActions } from "@/components/common/RowActions";
import { ResponsiveDialog, useIsBottomSheet } from "@/components/common/ResponsiveDialog";

interface Props {
  name: string;
  withdrawn: boolean;
  busy: boolean;
  onEdit?: () => void;
  onWithdraw?: () => void;
  onReinstate?: () => void;
  onRemove?: () => void;
}

export function PlayerActionsMenu({
  name,
  withdrawn,
  busy,
  onEdit,
  onWithdraw,
  onReinstate,
  onRemove,
}: Props) {
  const isSheet = useIsBottomSheet();
  const [open, setOpen] = useState(false);
  const actions = [
    ...(onEdit ? [{ label: "Edit player", Icon: Pencil, run: onEdit, destructive: false }] : []),
    ...(withdrawn && onReinstate
      ? [{ label: "Reinstate", Icon: UserPlus, run: onReinstate, destructive: false }]
      : onWithdraw
        ? [{ label: "Withdraw…", Icon: UserMinus, run: onWithdraw, destructive: false }]
        : []),
    ...(onRemove ? [{ label: "Remove", Icon: Trash2, run: onRemove, destructive: true }] : []),
  ];
  if (actions.length === 0) return null;

  if (isSheet) {
    return (
      <>
        <Button
          variant="ghost"
          size="icon"
          className="size-11 rounded-full"
          aria-label={`Actions for ${name}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          disabled={busy}
          onClick={() => setOpen(true)}
        >
          <MoreVertical aria-hidden="true" />
        </Button>
        <ResponsiveDialog open={open} onOpenChange={setOpen} title={name}>
          <div className="flex flex-col gap-1">
            {actions.map(({ label, Icon, run, destructive }) => (
              <Button
                key={label}
                variant="ghost"
                className={`min-h-12 justify-start ${destructive ? "border-t border-border text-destructive hover:text-destructive" : ""}`}
                disabled={busy}
                onClick={() => {
                  setOpen(false);
                  run();
                }}
              >
                <Icon aria-hidden="true" />
                {label}
              </Button>
            ))}
          </div>
        </ResponsiveDialog>
      </>
    );
  }

  return (
    <RowActions label={`Actions for ${name}`}>
      {actions.map(({ label, Icon, run, destructive }) => (
        <div key={label}>
          {destructive ? <DropdownMenuSeparator /> : null}
          <DropdownMenuItem
            disabled={busy}
            onSelect={run}
            className={destructive ? "text-destructive focus:text-destructive" : undefined}
          >
            <Icon aria-hidden="true" />
            {label}
          </DropdownMenuItem>
        </div>
      ))}
    </RowActions>
  );
}
