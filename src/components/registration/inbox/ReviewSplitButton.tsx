// Registration Center — the single primary Review control (UI only).
//
// One default action plus a dropdown of the other destinations. The default is
// chosen by `reviewTargetFor`, which reuses the existing payment settings; the
// button never changes a status, it only navigates.

import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { DecoratedInboxRow } from "@/lib/registration/inbox";

import { paymentSearchRef, reviewActionLabel, reviewTargetFor } from "./reviewRouting";

export interface ReviewSplitButtonProps {
  row: DecoratedInboxRow;
  paymentFirst: boolean;
  onOpen: (id: string) => void;
  onOpenPayment?: (reference: string) => void;
  onOpenTimeline?: (id: string) => void;
  className?: string;
}

export function ReviewSplitButton({
  row,
  paymentFirst,
  onOpen,
  onOpenPayment,
  onOpenTimeline,
  className,
}: ReviewSplitButtonProps) {
  const target = onOpenPayment ? reviewTargetFor(row, paymentFirst) : "registration";
  const run = (next: "payment" | "registration") => {
    if (next === "payment" && onOpenPayment) onOpenPayment(paymentSearchRef(row));
    else onOpen(row.id);
  };

  return (
    <div className={className ?? "flex justify-end"}>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="min-h-11 rounded-r-none"
        onClick={() => run(target)}
      >
        {reviewActionLabel(target)}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-11 rounded-l-none border-l-0 px-2"
            aria-label={`More review options for ${row.full_name}`}
          >
            <ChevronDown className="size-4" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => run("registration")}>
            {target === "registration" ? "✓ " : ""}Review registration
          </DropdownMenuItem>
          {onOpenPayment && row.payment_status !== null ? (
            <DropdownMenuItem onSelect={() => run("payment")}>
              {target === "payment" ? "✓ " : ""}Review payment
            </DropdownMenuItem>
          ) : null}
          {onOpenTimeline ? (
            <DropdownMenuItem onSelect={() => onOpenTimeline(row.id)}>
              View timeline
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
