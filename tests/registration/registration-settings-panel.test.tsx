// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { RegistrationSettingsPanel } from "@/components/registration/builder/RegistrationSettingsPanel";
import type { FormSettingsInput } from "@/services/registration/registrationForms.schema";

afterEach(cleanup);

const initial: FormSettingsInput = {
  name: "Internal tournament registration",
  description: null,
  opens_at: null,
  closes_at: null,
  capacity: 64,
  waitlist_enabled: true,
  approval_mode: "manual",
  duplicate_policy: "block",
  confirmation_message: null,
  coupon_enabled: false,
  coupon_code: null,
  coupon_discount: null,
};

function Panel() {
  const [settings, setSettings] = useState(initial);
  return (
    <RegistrationSettingsPanel
      settings={settings}
      onChange={(patch) => setSettings((current) => ({ ...current, ...patch }))}
    />
  );
}

describe("registration rules presentation", () => {
  it("keeps the rules fields without a form-name section", () => {
    render(<Panel />);
    expect(screen.queryByLabelText("Form name")).toBeNull();
    expect(screen.queryByText("Form")).toBeNull();
    expect((screen.getByLabelText("Capacity") as HTMLInputElement).value).toBe("64");
    expect(screen.getByLabelText("Waiting list enabled")).toBeTruthy();
  });

  it("never rewrites the saved name from the rules panel", () => {
    const onChange = vi.fn();
    render(<RegistrationSettingsPanel settings={initial} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("Capacity"), { target: { value: "40" } });
    expect(onChange).toHaveBeenCalledWith({ capacity: 40 });
    expect(onChange.mock.calls.some(([patch]) => "name" in patch)).toBe(false);
  });

  it("enables coupon configuration from the organizer settings", () => {
    const onChange = vi.fn();
    render(<RegistrationSettingsPanel settings={initial} entryFee={100} onChange={onChange} />);

    fireEvent.click(screen.getByLabelText("Enable coupon"));

    expect(onChange).toHaveBeenCalledWith({ coupon_enabled: true });
  });

  it("clears saved coupon values when the organizer disables coupons", () => {
    const savedSettings: FormSettingsInput = {
      ...initial,
      coupon_enabled: true,
      coupon_code: "WELCOME50",
      coupon_discount: 50,
    };
    const onChange = vi.fn();
    render(
      <RegistrationSettingsPanel settings={savedSettings} entryFee={100} onChange={onChange} />,
    );

    fireEvent.click(screen.getByLabelText("Enable coupon"));

    expect(onChange).toHaveBeenCalledWith({
      coupon_enabled: false,
      coupon_code: null,
      coupon_discount: null,
    });
  });

  it("saves edited coupon configuration through the settings change handler", () => {
    const savedSettings: FormSettingsInput = {
      ...initial,
      coupon_enabled: true,
      coupon_code: "WELCOME50",
      coupon_discount: 50,
    };
    const onChange = vi.fn();
    render(
      <RegistrationSettingsPanel settings={savedSettings} entryFee={100} onChange={onChange} />,
    );

    fireEvent.change(screen.getByLabelText("Coupon code"), { target: { value: "SUMMER25" } });
    fireEvent.change(screen.getByLabelText("Fixed discount amount (₹)"), {
      target: { value: "25" },
    });

    expect(onChange).toHaveBeenNthCalledWith(1, { coupon_code: "SUMMER25" });
    expect(onChange).toHaveBeenNthCalledWith(2, { coupon_discount: 25 });
  });

  it("shows the saved coupon values when editing registration settings", () => {
    const savedSettings: FormSettingsInput = {
      ...initial,
      coupon_enabled: true,
      coupon_code: "WELCOME50",
      coupon_discount: 50,
    };
    render(
      <RegistrationSettingsPanel settings={savedSettings} entryFee={100} onChange={vi.fn()} />,
    );

    expect((screen.getByLabelText("Coupon code") as HTMLInputElement).value).toBe("WELCOME50");
    expect((screen.getByLabelText("Fixed discount amount (₹)") as HTMLInputElement).value).toBe(
      "50",
    );
  });
});
