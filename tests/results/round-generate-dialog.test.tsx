// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RoundGenerateDialog } from "@/components/rounds/RoundGenerateDialog";

afterEach(cleanup);

function show(eligible: number, overrides = {}) {
  const onConfirm = vi.fn();
  const onDismiss = vi.fn();
  render(
    <RoundGenerateDialog
      open
      roundNumber={6}
      regenerate={false}
      eligibility={{ uses_check_in: true, eligible, not_checked_in: 1, withdrawn: 1 }}
      enrolledCount={12}
      loading={false}
      failed={false}
      busy={false}
      onConfirm={onConfirm}
      onDismiss={onDismiss}
      {...overrides}
    />,
  );
  return { onConfirm, onDismiss };
}

describe("Round generation confirmation guards", () => {
  it.each([0, 1])("refuses generation with %i eligible players", (eligible) => {
    const { onConfirm } = show(eligible);
    fireEvent.click(screen.getByRole("button", { name: "Generate round" }));
    expect(onConfirm).not.toHaveBeenCalled();
  });
  it("permits generation with the required 2 eligible players", () => {
    const { onConfirm } = show(2);
    fireEvent.click(screen.getByRole("button", { name: "Generate round" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
  it("does not substitute total enrollments for the checked-in pool", () => {
    const { onConfirm } = show(1, { enrolledCount: 50 });
    fireEvent.click(screen.getByRole("button", { name: "Generate round" }));
    expect(onConfirm).not.toHaveBeenCalled();
  });
  it("uses active enrollments when the existing fallback has no registrations", () => {
    const { onConfirm } = show(0, {
      eligibility: { uses_check_in: false, eligible: 0, not_checked_in: 0, withdrawn: 1 },
      enrolledCount: 2,
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate round" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
  it.each([{ loading: true }, { failed: true }, { busy: true }, { eligibility: undefined }])(
    "refuses unavailable or pending confirmations: %j",
    (override) => {
      const { onConfirm } = show(5, override);
      fireEvent.click(screen.getByRole("button", { name: "Generate round" }));
      expect(onConfirm).not.toHaveBeenCalled();
    },
  );
  it("cancels without generating", () => {
    const { onConfirm, onDismiss } = show(5);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });
  it("keeps regeneration on the same confirmation callback", () => {
    const { onConfirm } = show(5, { regenerate: true });
    fireEvent.click(screen.getByRole("button", { name: "Regenerate round" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
