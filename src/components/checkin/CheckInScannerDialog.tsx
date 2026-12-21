// Phase 6.0 Sprint 2 — full-screen QR scanner for the check-in desk.
//
// Camera lifecycle lives in `useQrScanner`; validation and the attendance
// write live in the check-in service. This component only orchestrates the
// scan → preview → confirm → resume loop.
//
// Resume behaviour: the camera is paused only while a decision is genuinely
// pending (a validated pass awaiting confirm, or a confirm in flight). Once a
// player is checked in the result card stays up as the receipt, but the desk
// is never locked — the organizer can hit "Scan next player" immediately, or
// simply present the next pass and the card is replaced by the new scan.
// There is no artificial resume timer.

import { CameraOff, Loader2, QrCode } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { CheckInScanResult } from "@/components/checkin/CheckInScanResult";
import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { Button } from "@/components/ui/button";
import { SCANNER_ERROR_MESSAGES, useQrScanner } from "@/hooks/useQrScanner";
import type { ScanOutcome } from "@/lib/checkin/scan";

export interface CheckInScannerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isValidating: boolean;
  isSubmitting: boolean;
  onScan: (payload: string) => Promise<ScanOutcome>;
  onConfirm: (registrationId: string) => Promise<ScanOutcome>;
}

export function CheckInScannerDialog({
  open,
  onOpenChange,
  isValidating,
  isSubmitting,
  onScan,
  onConfirm,
}: CheckInScannerDialogProps) {
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  /** Guards overlapping validate/confirm round-trips. */
  const busyRef = useRef(false);
  /** Last payload accepted for validation — duplicate-scan protection. */
  const lastPayloadRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      setOutcome(null);
      busyRef.current = false;
      lastPayloadRef.current = null;
    }
  }, [open]);

  const handleDecode = useCallback(
    (payload: string) => {
      // Ignore while a round-trip is in flight and while the same pass is
      // still in front of the camera.
      if (busyRef.current || payload === lastPayloadRef.current) return;
      busyRef.current = true;
      lastPayloadRef.current = payload;
      void onScan(payload)
        .then(setOutcome)
        .finally(() => {
          busyRef.current = false;
        });
    },
    [onScan],
  );

  const dismiss = useCallback(() => {
    setOutcome(null);
    lastPayloadRef.current = null;
  }, []);

  const confirm = useCallback(() => {
    if (outcome?.kind !== "ready" || busyRef.current) return;
    busyRef.current = true;
    void onConfirm(outcome.player.registration_id)
      .then(setOutcome)
      .finally(() => {
        busyRef.current = false;
      });
  }, [onConfirm, outcome]);

  // Pause only while the organizer owes the desk a decision on this pass.
  const decisionPending = outcome?.kind === "ready" || isSubmitting;

  const { videoRef, status, errorKind, retry } = useQrScanner({
    active: open,
    paused: decisionPending,
    onDecode: handleDecode,
  });

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={
        <>
          <QrCode className="size-5" aria-hidden />
          Scan registration pass
        </>
      }
      className="flex max-h-[90vh] w-full max-w-lg flex-col gap-4 overflow-y-auto p-6"
      sheetClassName="max-h-[94dvh]"
    >
      <div className="relative aspect-square w-full shrink-0 overflow-hidden rounded bg-muted sm:aspect-video">
        <video
          ref={videoRef}
          className="size-full object-cover"
          muted
          playsInline
          aria-label="Camera preview"
        />
        {status === "scanning" && !decisionPending ? (
          <div
            className="pointer-events-none absolute inset-8 rounded-lg border-2 border-primary/80"
            aria-hidden
          />
        ) : null}
        {status === "starting" ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/80 type-subheadline">
            <Loader2 className="size-6 animate-spin" aria-hidden />
            Starting camera…
          </div>
        ) : null}
        {status === "error" && errorKind !== null ? (
          <div
            role="alert"
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background/95 px-6 text-center type-subheadline"
          >
            <CameraOff className="size-6 text-destructive" aria-hidden />
            <p>{SCANNER_ERROR_MESSAGES[errorKind]}</p>
            {errorKind === "unsupported" ? null : (
              <Button type="button" variant="outline" className="min-h-11" onClick={retry}>
                Try again
              </Button>
            )}
          </div>
        ) : null}
      </div>

      {isValidating ? (
        <p
          className="flex items-center gap-2 type-subheadline text-muted-foreground"
          aria-live="polite"
        >
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Checking pass…
        </p>
      ) : null}

      {outcome ? (
        <CheckInScanResult
          outcome={outcome}
          isSubmitting={isSubmitting}
          onConfirm={confirm}
          onDismiss={dismiss}
        />
      ) : (
        <p className="type-subheadline text-muted-foreground">
          Point the camera at the player&apos;s pass. Scanning stays open, so you can check in
          players one after another.
        </p>
      )}
    </ResponsiveDialog>
  );
}
