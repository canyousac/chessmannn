// Phase 6.0 Sprint 3 — manual check-in confirmation.
//
// Deliberately thin: it reuses `CheckInScanResult`, the exact card the QR
// scanner shows, so both entry methods present identical information and the
// same confirm affordance. Only `method = "manual"` differs.

import { UserSearch } from "lucide-react";
import { useEffect, useState } from "react";

import { CheckInScanResult } from "@/components/checkin/CheckInScanResult";
import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { AttendanceRow } from "@/lib/checkin/attendance";
import type { ScanOutcome } from "@/lib/checkin/scan";

export interface CheckInManualDialogProps {
  /** The roster row the organizer clicked, or `null` when closed. */
  row: AttendanceRow | null;
  onOpenChange: (open: boolean) => void;
  isValidating: boolean;
  isSubmitting: boolean;
  /** Same validation pipeline as the QR scanner. */
  onPreview: (registrationId: string) => Promise<ScanOutcome>;
  onConfirm: (registrationId: string) => Promise<ScanOutcome>;
}

export function CheckInManualDialog({
  row,
  onOpenChange,
  isValidating,
  isSubmitting,
  onPreview,
  onConfirm,
}: CheckInManualDialogProps) {
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const registrationId = row?.registration_id ?? null;

  useEffect(() => {
    if (registrationId === null) {
      setOutcome(null);
      return;
    }
    let cancelled = false;
    setOutcome(null);
    void onPreview(registrationId).then((next) => {
      if (!cancelled) setOutcome(next);
    });
    return () => {
      cancelled = true;
    };
  }, [onPreview, registrationId]);

  const confirm = () => {
    if (registrationId === null) return;
    void onConfirm(registrationId).then(setOutcome);
  };

  return (
    <ResponsiveDialog
      open={row !== null}
      onOpenChange={onOpenChange}
      title={
        <>
          <UserSearch className="size-5" aria-hidden />
          Manual check-in
        </>
      }
      className="sm:max-w-lg"
    >
      {outcome === null ? (
        <div className="space-y-2" aria-busy={isValidating}>
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      ) : (
        <CheckInScanResult
          outcome={outcome}
          isSubmitting={isSubmitting}
          onConfirm={confirm}
          onDismiss={() => onOpenChange(false)}
        />
      )}
    </ResponsiveDialog>
  );
}
