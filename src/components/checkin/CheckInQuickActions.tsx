// Phase 6.1 — the single desk action: scan a pass.
//
// Compact horizontal bar: icon + copy on the left, Start scanning on the right.
// Player search lives exclusively in the roster toolbar (`CheckInFilters`).

import { ScanLine } from "lucide-react";

import { Button } from "@/components/ui/button";

export interface CheckInQuickActionsProps {
  onStartScanning: () => void;
  scanDisabled: boolean;
}

export function CheckInQuickActions({ onStartScanning, scanDisabled }: CheckInQuickActionsProps) {
  return (
    <section
      aria-label="Scan QR code"
      className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-hairline bg-surface-2 px-3.5 py-2.5"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className="grid size-8 shrink-0 place-items-center rounded-md bg-bg-accent text-text-accent"
          aria-hidden
        >
          <ScanLine className="size-4" />
        </span>
        <p className="min-w-0 type-subheadline font-medium leading-tight">
          Scan a player&apos;s QR code to check them in
        </p>
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="shrink-0"
        onClick={onStartScanning}
        disabled={scanDisabled}
      >
        <ScanLine className="size-4" aria-hidden />
        Start scanning
      </Button>
    </section>
  );
}
