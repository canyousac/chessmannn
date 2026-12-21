// @vitest-environment jsdom
import type { ComponentType } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-query", () => ({
  keepPreviousData: (data: unknown) => data,
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data:
      queryKey[0] === "organization-payment-method"
        ? { active: true }
        : { options: { tournaments: [{ id: "event-1", name: "BlitZing Open" }] } },
  }),
}));
vi.mock("@/services/payment/paymentDashboard.functions", () => ({ getPaymentsOverview: vi.fn() }));
vi.mock("@/services/payment/organizationPayment.functions", () => ({
  getOrganizationPaymentMethod: vi.fn(),
}));
vi.mock("@/components/payment/dashboard/PaymentsOverview", () => ({
  PaymentsOverview: () => <div>Overview content</div>,
}));
vi.mock("@/components/payment/settings/OrganizationPaymentSettings", () => ({
  OrganizationPaymentSettings: () => <div>Setup content</div>,
}));
vi.mock("@/components/payment/dashboard/paymentsExport", () => ({ downloadPaymentsCsv: vi.fn() }));

import { Route } from "@/routes/_authenticated/payment-collection";

afterEach(cleanup);

describe("Payments tab header stability", () => {
  it("keeps the same header and selected filters mounted across both tabs", () => {
    const Page = Route.options.component as ComponentType;
    const { container } = render(<Page />);
    const events = screen.getByRole("combobox", { name: "Events" });
    const period = screen.getByRole("combobox", { name: "Reporting period" });
    fireEvent.change(events, { target: { value: "event-1" } });
    fireEvent.change(period, { target: { value: "7" } });
    const headerBefore = container.querySelector("header")?.innerHTML;

    fireEvent.click(screen.getByRole("tab", { name: "Payment setup" }));
    expect(screen.getByRole("tabpanel", { name: "Payment setup" })).toBeTruthy();
    expect(container.querySelector("header")?.innerHTML).toBe(headerBefore);
    expect(screen.getByRole("combobox", { name: "Events" })).toBe(events);
    expect(screen.getByText("Accepting payments")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Export" })).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    expect(screen.getByRole("tabpanel", { name: "Overview" })).toBeTruthy();
    expect(container.querySelector("header")?.innerHTML).toBe(headerBefore);
    expect((events as HTMLSelectElement).value).toBe("event-1");
    expect((period as HTMLSelectElement).value).toBe("7");
  });
});
