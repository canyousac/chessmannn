// Phase 2.5 — the review panel (right rail on desktop, bottom sheet on mobile).
//
// Actions offered come from `availableActions`, i.e. straight from the Phase 2.2
// status machine, so the UI can never offer a transition SQL would refuse.
// Editing reuses the shared form renderer and the shared validation engine.
//
// The body itself now lives in `RegistrationDetailBody` so the identical review
// sections can also render on the full-page review workspace.

import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import type { RegistrationAnswers } from "@/lib/registration/validation";
import type { ConfirmationStateResult } from "@/services/registration/registrationConfirmation.functions";
import type { RegistrationDetail } from "@/services/registration/registrationInbox.functions";

import { RegistrationDetailBody } from "./RegistrationDetailBody";

export interface RegistrationDetailPanelProps {
  open: boolean;
  detail: RegistrationDetail | null;
  loading: boolean;
  pending: boolean;
  onOpenChange: (open: boolean) => void;
  onAction: (to: string, requiresNote: boolean) => void;
  onSaveAnswers: (answers: RegistrationAnswers) => void;
  onResolveDuplicate?: () => void;
  /** Cross-navigation into the payment review for this registration. */
  onOpenPayment?: (reference: string) => void;
  /** Paid tournaments approve from Payment Review — show a guiding banner. */
  paymentFirst?: boolean;
  // Phase 4 — optional so every existing call site keeps working unchanged.
  confirmation?: ConfirmationStateResult | null;
  confirmationLoading?: boolean;
  onConfirm?: () => void;
}

export function RegistrationDetailPanel({
  open,
  detail,
  loading,
  pending,
  onOpenChange,
  onAction,
  onSaveAnswers,
  onResolveDuplicate,
  onOpenPayment,
  paymentFirst = false,
  confirmation = null,
  confirmationLoading = false,
  onConfirm,
}: RegistrationDetailPanelProps) {
  const isMobile = useIsMobile();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        className="flex w-full flex-col gap-6 overflow-y-auto sm:max-w-xl"
      >
        {loading || !detail ? (
          <div className="space-y-3 pt-8">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <RegistrationDetailBody
            variant="sheet"
            detail={detail}
            pending={pending}
            onAction={onAction}
            onSaveAnswers={onSaveAnswers}
            {...(onResolveDuplicate ? { onResolveDuplicate } : {})}
            {...(onOpenPayment ? { onOpenPayment } : {})}
            paymentFirst={paymentFirst}
            confirmation={confirmation}
            confirmationLoading={confirmationLoading}
            {...(onConfirm ? { onConfirm } : {})}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
