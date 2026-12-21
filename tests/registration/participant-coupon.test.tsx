// @vitest-environment jsdom

import { useState, type ComponentProps, type ReactNode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RegistrationCheckoutPage } from "@/components/registration/public/RegistrationCheckoutPage";
import {
  calculateRegistrationCoupon,
  type RegistrationCouponApplication,
} from "@/services/registration/registrationCoupon";
import { formatDirectoryAmount } from "@/lib/registration/directory";

vi.mock("@/components/registration/public/RegistrationReferenceShell", () => ({
  RegistrationReferenceShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

window.matchMedia =
  window.matchMedia ||
  ((query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList);

afterEach(cleanup);

const couponConfiguration = {
  coupon_enabled: true,
  coupon_code: "WELCOME50",
  coupon_discount: 50,
};

function checkoutProps(overrides: Partial<ComponentProps<typeof RegistrationCheckoutPage>> = {}) {
  return {
    target: { title: "City Open", bannerUrl: null, date: null, time: null },
    fields: [],
    answers: {},
    onChange: () => {},
    honeypot: "",
    onHoneypotChange: () => {},
    entryFee: 500,
    currency: "INR",
    onSubmit: () => {},
    ...overrides,
  };
}

function AppliedCouponCheckout() {
  const [application, setApplication] = useState<RegistrationCouponApplication | null>({
    code: "WELCOME50",
    entryFee: 500,
    discount: 50,
    payable: 450,
    currency: "INR",
  });

  return (
    <RegistrationCheckoutPage
      {...checkoutProps()}
      couponEnabled
      couponApplication={application}
      onApplyCoupon={() => {}}
      onRemoveCoupon={() => setApplication(null)}
    />
  );
}

describe("participant coupon calculation", () => {
  it("accepts a valid code case-insensitively and trims whitespace", () => {
    expect(
      calculateRegistrationCoupon({
        enteredCode: "  welcome50 ",
        configuration: couponConfiguration,
        entryFee: 500,
        currency: "INR",
      }),
    ).toEqual({
      code: "welcome50",
      entryFee: 500,
      discount: 50,
      payable: 450,
      currency: "INR",
    });
  });

  it("rejects an invalid code", () => {
    expect(
      calculateRegistrationCoupon({
        enteredCode: "NOT-IT",
        configuration: couponConfiguration,
        entryFee: 500,
        currency: "INR",
      }),
    ).toBeNull();
  });

  it("rejects coupons when disabled", () => {
    expect(
      calculateRegistrationCoupon({
        enteredCode: "WELCOME50",
        configuration: { ...couponConfiguration, coupon_enabled: false },
        entryFee: 500,
        currency: "INR",
      }),
    ).toBeNull();
  });

  it("rejects an empty code", () => {
    expect(
      calculateRegistrationCoupon({
        enteredCode: "   ",
        configuration: couponConfiguration,
        entryFee: 500,
        currency: "INR",
      }),
    ).toBeNull();
  });

  it("rejects a discount greater than the entry fee", () => {
    expect(
      calculateRegistrationCoupon({
        enteredCode: "WELCOME50",
        configuration: { ...couponConfiguration, coupon_discount: 501 },
        entryFee: 500,
        currency: "INR",
      }),
    ).toBeNull();
  });

  it("rejects a discount equal to the entry fee", () => {
    expect(
      calculateRegistrationCoupon({
        enteredCode: "WELCOME50",
        configuration: { ...couponConfiguration, coupon_discount: 500 },
        entryFee: 500,
        currency: "INR",
      }),
    ).toBeNull();
  });

  it("calculates the final payable from the trusted entry fee", () => {
    const application = calculateRegistrationCoupon({
      enteredCode: "WELCOME50",
      configuration: couponConfiguration,
      entryFee: 500,
      currency: "INR",
    });
    expect(application?.payable).toBe(450);
    expect(application?.discount).toBe(50);
  });
});

describe("participant coupon checkout UI", () => {
  it("shows the server-calculated entry, discount, and payable amount", () => {
    render(<AppliedCouponCheckout />);

    expect(screen.getByText("Entry fee", { selector: ".ln span" })).toBeTruthy();
    expect(screen.getByText("Coupon discount", { selector: ".ln span" })).toBeTruthy();
    expect(screen.getByText("Final payable", { selector: ".ln span" })).toBeTruthy();
    expect(screen.getAllByText(formatDirectoryAmount(450, "INR")).length).toBeGreaterThan(0);
  });

  it("removes an applied coupon", () => {
    render(<AppliedCouponCheckout />);

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    expect(screen.queryByText("Coupon discount")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Have a coupon code?" }));
    expect(screen.getByPlaceholderText("Enter coupon code")).toBeTruthy();
  });

  it("shows the coupon section on the public checkout when coupons are enabled", () => {
    render(<RegistrationCheckoutPage {...checkoutProps()} couponEnabled />);

    expect(screen.getByRole("button", { name: "Have a coupon code?" })).toBeTruthy();
    expect(screen.queryByPlaceholderText("Enter coupon code")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Have a coupon code?" }));
    expect(screen.getByPlaceholderText("Enter coupon code")).toBeTruthy();
  });

  it("keeps the coupon section hidden and checkout pricing unchanged when disabled", () => {
    render(<RegistrationCheckoutPage {...checkoutProps()} couponEnabled={false} />);

    expect(screen.getByText("Total", { selector: ".ln span" })).toBeTruthy();
    expect(screen.getAllByText(formatDirectoryAmount(500, "INR")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Have a coupon code?")).toBeNull();
  });

  it("shows a clear validation error", () => {
    render(
      <RegistrationCheckoutPage
        {...checkoutProps()}
        couponEnabled
        couponError="This coupon code is not valid for this registration. Check the code and try again."
      />,
    );

    expect(screen.getByRole("alert").textContent).toContain("coupon code is not valid");
    expect(screen.getByPlaceholderText("Enter coupon code")).toBeTruthy();
  });

  it("submits the entered code to its server-backed callback", () => {
    const onApplyCoupon = vi.fn();
    render(
      <RegistrationCheckoutPage {...checkoutProps()} couponEnabled onApplyCoupon={onApplyCoupon} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Have a coupon code?" }));
    fireEvent.change(screen.getByPlaceholderText("Enter coupon code"), {
      target: { value: "WELCOME50" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    expect(onApplyCoupon).toHaveBeenCalledWith("WELCOME50");
  });

  it("keeps the mobile payment action on the existing validated submit flow", () => {
    const onSubmit = vi.fn();
    render(<RegistrationCheckoutPage {...checkoutProps({ onSubmit })} />);

    fireEvent.click(screen.getByRole("button", { name: "Mobile Proceed to Payment" }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
