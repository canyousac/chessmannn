// Phase 2.5 — mobile list.
//
// Same decorated rows as the desktop grid; only the composition differs. Rows
// share one grouped surface and one hairline instead of a bordered card each,
// so a long queue stays scannable on a phone.

import { Checkbox } from "@/components/ui/checkbox";
import { MobileList, MobileListRow } from "@/components/common/MobileList";
import type { DecoratedInboxRow } from "@/lib/registration/inbox";

import { InboxBadges, StatusBadge } from "./InboxBadges";
import { ReviewSplitButton } from "./ReviewSplitButton";

export interface InboxCardsProps {
  rows: readonly DecoratedInboxRow[];
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onOpen: (id: string) => void;
  onOpenPayment?: (reference: string) => void;
  onOpenTimeline?: (id: string) => void;
  paymentFirst?: boolean;
}

export function InboxCards({
  rows,
  selected,
  onToggle,
  onOpen,
  onOpenPayment,
  onOpenTimeline,
  paymentFirst = false,
}: InboxCardsProps) {
  return (
    <MobileList>
      {rows.map((row) => (
        <MobileListRow
          key={row.id}
          leading={
            <Checkbox
              checked={selected.has(row.id)}
              aria-label={`Select ${row.full_name}`}
              onCheckedChange={() => onToggle(row.id)}
            />
          }
          primary={row.full_name}
          secondary={
            [row.email, row.phone, row.club].filter(Boolean).join(" · ") || "No contact details"
          }
          status={
            <>
              <StatusBadge status={row.status} paymentStatus={row.payment_status} />
              <span className="mobile-meta-text">
                {row.waitlist_position === null
                  ? new Date(row.submitted_at).toLocaleDateString()
                  : `Waitlist #${row.waitlist_position}`}
              </span>
              <span className="text-text-tertiary font-mono type-caption-2">{row.reference}</span>
              <InboxBadges badges={row.badges} />
            </>
          }
          trailing={
            <ReviewSplitButton
              row={row}
              paymentFirst={paymentFirst}
              onOpen={onOpen}
              className="flex shrink-0"
              {...(onOpenPayment ? { onOpenPayment } : {})}
              {...(onOpenTimeline ? { onOpenTimeline } : {})}
            />
          }
        />
      ))}
    </MobileList>
  );
}
