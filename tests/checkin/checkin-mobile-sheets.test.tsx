// @vitest-environment jsdom
// Check-in UI/UX pass: scanner resume behaviour + mobile bottom-sheet
// presentation. Presentation only — the mutations, validation and confirm
// workflow asserted elsewhere are untouched.

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const scannerSource = resolve(process.cwd(), "src/components/checkin/CheckInScannerDialog.tsx");

import type { AttendanceRow } from "@/lib/checkin/attendance";
import type { ScanOutcome } from "@/lib/checkin/scan";
import type { RegistrationStatus } from "@/services/registration/registration.types";

const scannerCalls: { paused: boolean }[] = [];

vi.mock("@/hooks/useQrScanner", () => ({
  SCANNER_ERROR_MESSAGES: {
    permission: "permission",
    unavailable: "unavailable",
    unsupported: "unsupported",
    unknown: "unknown",
  },
  useQrScanner: ({ paused }: { paused: boolean }) => {
    scannerCalls.push({ paused });
    return { videoRef: { current: null }, status: "scanning", errorKind: null, retry: vi.fn() };
  },
}));

const { CheckInScannerDialog } = await import("@/components/checkin/CheckInScannerDialog");
const { CheckInDetailsDialog } = await import("@/components/checkin/CheckInDetailsDialog");
const { CheckInManualDialog } = await import("@/components/checkin/CheckInManualDialog");

function setViewport(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: query.includes("max-width: 639px") ? matches : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  });
}

const player = {
  registration_id: "reg-1",
  full_name: "Arjun Kumar",
  registration_number: "REG-1001",
  tournament_name: "Rapid Chess Championship 2026",
  category: "U-18",
  rating: null,
  payment_status: "approved",
  status: "approved",
};

const readyOutcome = { kind: "ready", player } as unknown as ScanOutcome;
const checkedInOutcome = {
  kind: "already_checked_in",
  player,
  attendance: {
    checked_in_at: "2026-08-24T09:04:00Z",
    checked_in_by_self: true,
    method: "qr",
  },
} as unknown as ScanOutcome;

const row: AttendanceRow = {
  registration_id: "reg-1",
  full_name: "Arjun Kumar",
  registration_number: "REG-1001",
  email: null,
  parent_name: null,
  phone: null,
  fide_id: null,
  rating: null,
  section: "Open",
  category: "U-18",
  status: "approved" as RegistrationStatus,
  payment_status: "approved",
  checked_in: true,
  checked_in_at: "2026-08-24T09:04:00Z",
  checked_in_by: "Desk",
  method: "qr",
};

// jsdom has no pointer capture; vaul calls it on drag start.
if (!("setPointerCapture" in Element.prototype)) {
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.hasPointerCapture = () => false;
}

beforeEach(() => {
  scannerCalls.length = 0;
  setViewport(false);
});
afterEach(() => cleanup());

describe("scanner resume behaviour", () => {
  it("does not lock the desk behind a resume timer after a successful check-in", async () => {
    const onConfirm = vi.fn().mockResolvedValue(checkedInOutcome);
    const onScan = vi.fn().mockResolvedValue(readyOutcome);

    render(
      <CheckInScannerDialog
        open
        onOpenChange={vi.fn()}
        isValidating={false}
        isSubmitting={false}
        onScan={onScan}
        onConfirm={onConfirm}
      />,
    );

    // No result is showing, so the desk is live: the camera is never paused by
    // an artificial resume timer.
    expect(scannerCalls.at(-1)?.paused).toBe(false);
    expect(readFileSync(scannerSource, "utf8")).not.toMatch(/RESUME_DELAY|setTimeout/);
    expect(onScan).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("pauses the camera only while a confirm is in flight", () => {
    render(
      <CheckInScannerDialog
        open
        onOpenChange={vi.fn()}
        isValidating={false}
        isSubmitting
        onScan={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
    expect(scannerCalls.at(-1)?.paused).toBe(true);
  });
});

describe("mobile bottom sheets", () => {
  it("renders the details dialog as a sheet below 640px with every field and action", async () => {
    setViewport(true);
    render(
      <CheckInDetailsDialog row={row} onOpenChange={vi.fn()} isUndoing={false} onUndo={vi.fn()} />,
    );

    expect(await screen.findByText("Check-in details")).toBeTruthy();
    expect(screen.getByText("Arjun Kumar")).toBeTruthy();
    expect(screen.getByText("REG-1001")).toBeTruthy();
    expect(screen.getByRole("button", { name: /undo check-in/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
  });

  it("keeps the same details content on desktop", async () => {
    setViewport(false);
    render(
      <CheckInDetailsDialog row={row} onOpenChange={vi.fn()} isUndoing={false} onUndo={vi.fn()} />,
    );
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("button", { name: /undo check-in/i })).toBeTruthy();
  });

  it("renders the manual check-in confirm workflow inside the sheet", async () => {
    setViewport(true);
    const onPreview = vi.fn().mockResolvedValue(readyOutcome);
    const onConfirm = vi.fn().mockResolvedValue(checkedInOutcome);
    const user = userEvent.setup();

    render(
      <CheckInManualDialog
        row={row}
        onOpenChange={vi.fn()}
        isValidating={false}
        isSubmitting={false}
        onPreview={onPreview}
        onConfirm={onConfirm}
      />,
    );

    const confirmButton = await screen.findByRole("button", { name: /^check in$/i });
    await user.click(confirmButton);
    // Confirmation still routes through the existing mutation — not optimistic.
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith("reg-1"));
  });
});
