// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useState } from "react";
import { EntryFeeEditor, type EntryFeeState } from "@/components/payment/settings/EntryFeeEditor";

afterEach(cleanup);
const initial: EntryFeeState = {
  provider: "qr_upi",
  entryFee: "300",
  currency: "INR",
  customInstructions: "Use your registration number",
  allowFreeRegistration: false,
};
function Editor() {
  const [form, setForm] = useState(initial);
  return (
    <EntryFeeEditor
      form={form}
      patch={(value) => setForm((current) => ({ ...current, ...value }))}
      providers={[{ id: "qr_upi", label: "UPI QR payment" }]}
      scope="event"
    />
  );
}
describe("entry fee reference presentation", () => {
  it("keeps the saved fee, provider and instructions visible", () => {
    render(<Editor />);
    expect((screen.getByLabelText("Entry fee") as HTMLInputElement).value).toBe("300");
    expect(screen.getAllByText("UPI QR payment").length).toBeGreaterThan(0);
    expect(
      (screen.getByLabelText("Instructions for this event") as HTMLTextAreaElement).value,
    ).toBe("Use your registration number");
    expect(screen.getByRole("status").textContent).toMatch(/asked for .*300/);
  });
  it("keeps the fee ask and pay-later switch in sync with the draft", () => {
    render(<Editor />);
    const payLater = screen.getByRole("switch", { name: 'Allow "Pay Later"' });
    expect(payLater.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(payLater);
    expect(payLater.getAttribute("aria-checked")).toBe("true");
    fireEvent.change(screen.getByLabelText("Entry fee"), { target: { value: "0" } });
    expect(screen.getByText("Free entry. Players skip the payment step.")).toBeTruthy();
  });
  it("never renders a payment step preview", () => {
    render(<Editor />);
    expect(screen.queryByText("Payment step preview")).toBeNull();
    expect(screen.queryByText("Pay ₹300")).toBeNull();
  });
  it("renders no in-panel save button, the workspace header owns saving", () => {
    render(<Editor />);
    expect(screen.queryByRole("button", { name: /save/i })).toBeNull();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});
