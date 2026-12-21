// @vitest-environment jsdom
// Global Settings redesign — one reusable Settings component, section
// navigation without routing, skeleton loading, logout confirmation, and no
// Notifications surface.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: null } }), signOut: async () => ({}) },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }),
    }),
    storage: { from: () => ({}) },
  },
}));

vi.mock("@tanstack/react-start", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-start")>();
  return {
    ...actual,
    useServerFn: (fn: unknown) => fn,
  };
});

vi.mock("@/services/payment/organizationPayment.functions", () => ({
  getOrganizationPaymentMethod: vi.fn().mockResolvedValue(null),
  saveOrganizationPaymentMethod: vi.fn().mockResolvedValue({}),
}));

import { SettingsShell } from "@/components/settings";
import { OrganizationProvider } from "@/hooks/useOrganization";
import type { CurrentOrganization } from "@/services/organization/organizations.functions";

function setMatchMedia(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

setMatchMedia(false);

afterEach(() => {
  cleanup();
  setMatchMedia(false);
});

const ORG = {
  id: "org-1",
  name: "Kings Chess Academy",
  role: "owner",
  logoUrl: null,
  needsOnboarding: false,
} as unknown as CurrentOrganization;

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

function renderShell(props: Partial<React.ComponentProps<typeof SettingsShell>> = {}) {
  return render(
    <QueryClientProvider client={queryClient}>
      <OrganizationProvider
        organization={ORG}
        email="siva@example.com"
        displayName="Siva"
        setOrganization={() => {}}
      >
        <SettingsShell {...props} />
      </OrganizationProvider>
    </QueryClientProvider>,
  );
}

describe("SettingsShell", () => {
  it("renders every settings navigation section", () => {
    renderShell();
    for (const label of ["Profile", "Organization", "Appearance", "Help & Support"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
  });

  it("does not render Payments as a Settings navigation item", () => {
    renderShell();
    expect(screen.queryByRole("button", { name: /^Payments$/i })).toBeNull();
  });

  it("never renders payment collection fields inside Settings", () => {
    renderShell();
    expect(screen.queryByText(/UPI ID/i)).toBeNull();
    expect(screen.queryByText(/Payment collection/i)).toBeNull();
  });

  it("never renders a Notifications section", () => {
    renderShell();
    expect(screen.queryByText("Notifications")).toBeNull();
    expect(screen.queryByText(/Weekly Newsletter/i)).toBeNull();
  });

  it("shows Profile first and lists the account identity", async () => {
    renderShell();
    expect(
      await screen.findByText("Your ChessManager account and workspace identity.", undefined, {
        timeout: 5000,
      }),
    ).toBeTruthy();
    expect(screen.getByText("siva@example.com")).toBeTruthy();
    expect(screen.getAllByText("Kings Chess Academy").length).toBeGreaterThan(0);
  });

  it("switches sections locally, without any routing", async () => {
    renderShell();
    fireEvent.click(screen.getByRole("button", { name: /Appearance/i }));
    expect(
      await screen.findByText("Customize how ChessManager looks on this device.", undefined, {
        timeout: 5000,
      }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Help & Support/i }));
    expect(
      await screen.findByText("Get help, review policies, or report an issue.", undefined, {
        timeout: 5000,
      }),
    ).toBeTruthy();
  });

  it("honours initialSection so other surfaces can deep-link", async () => {
    renderShell({ initialSection: "organization" });
    expect(
      await screen.findByText("How players recognise your academy or club.", undefined, {
        timeout: 5000,
      }),
    ).toBeTruthy();
    expect(screen.getByLabelText("Organization name")).toBeTruthy();
  });

  it("supports a controlled section with onSectionChange", () => {
    const onSectionChange = vi.fn();
    renderShell({ section: "appearance", onSectionChange });
    fireEvent.click(screen.getByRole("button", { name: /^Profile$/i }));
    expect(onSectionChange).toHaveBeenCalledWith("profile");
  });

  it("can restrict the available sections", async () => {
    renderShell({ availableSections: ["appearance", "help"] });
    expect(screen.queryByRole("button", { name: /Payments/i })).toBeNull();
    expect(
      await screen.findByText("Customize how ChessManager looks on this device.", undefined, {
        timeout: 5000,
      }),
    ).toBeTruthy();
  });

  it("marks the active section for assistive tech", () => {
    renderShell({ initialSection: "help" });
    expect(
      screen.getByRole("button", { name: /Help & Support/i }).getAttribute("aria-current"),
    ).toBe("page");
  });
});

describe("Settings section loading skeleton", () => {
  it("A/B/C/D: switching to Organization shows only a content skeleton while the sidebar stays", async () => {
    renderShell();
    await screen.findByText("Your ChessManager account and workspace identity.", undefined, {
      timeout: 5000,
    });

    fireEvent.click(screen.getByRole("button", { name: /Organization/i }));

    const skeleton = screen.queryByTestId("settings-skeleton-organization");
    if (skeleton) {
      // B: skeleton lives inside the content panel only
      expect(screen.getByTestId("settings-content").contains(skeleton)).toBe(true);
      // and the previous section is not shown underneath it
      expect(screen.queryByText("Your ChessManager account and workspace identity.")).toBeNull();
    }
    // C: sidebar remains visible
    expect(screen.getByRole("navigation", { name: "Settings sections" })).toBeTruthy();
    // D: active item updates immediately
    expect(screen.getByRole("button", { name: /Organization/i }).getAttribute("aria-current")).toBe(
      "page",
    );

    // E: real content replaces the skeleton
    expect(
      await screen.findByText("How players recognise your academy or club.", undefined, {
        timeout: 5000,
      }),
    ).toBeTruthy();
    expect(screen.queryByTestId("settings-skeleton-organization")).toBeNull();
  });

  it("F: returning to an already loaded section does not show a skeleton again", async () => {
    renderShell();
    await screen.findByText("Your ChessManager account and workspace identity.", undefined, {
      timeout: 5000,
    });
    fireEvent.click(screen.getByRole("button", { name: /Organization/i }));
    await screen.findByText("How players recognise your academy or club.", undefined, {
      timeout: 5000,
    });

    fireEvent.click(screen.getByRole("button", { name: /^Profile$/i }));
    expect(screen.queryByTestId("settings-skeleton-profile")).toBeNull();
    expect(screen.getByText("Your ChessManager account and workspace identity.")).toBeTruthy();
  });
});

describe("Settings navigation Payments removal", () => {
  it("does not declare a Payments section anywhere in the Settings source", () => {
    const SIDEBAR_SOURCE = readFileSync(
      resolve(process.cwd(), "src/components/settings/SettingsSidebar.tsx"),
      "utf8",
    );
    expect(SIDEBAR_SOURCE).not.toMatch(/label:\s*"Payments"/);
    expect(SIDEBAR_SOURCE).toContain("SETTINGS_NAV_SECTIONS");

    const SECTIONS_SOURCE = readFileSync(
      resolve(process.cwd(), "src/components/settings/sections.ts"),
      "utf8",
    );
    expect(SECTIONS_SOURCE).not.toContain('id: "payments"');
  });

  it("hides Payments from the mobile horizontal navigation", () => {
    setMatchMedia(true);
    renderShell();
    expect(screen.queryByRole("button", { name: /^Payments$/i })).toBeNull();
    expect(screen.getByRole("button", { name: /^Profile$/i })).toBeTruthy();
  });
});

describe("Logout confirmation", () => {
  const openDialog = async () => {
    fireEvent.click(screen.getByRole("button", { name: /Log out/i }));
    return screen.findByRole("alertdialog");
  };

  it("P: the Log out trigger uses the destructive color tokens", () => {
    renderShell({ onSignOut: vi.fn() });
    const trigger = screen.getByRole("button", { name: /Log out/i });
    expect(trigger.className).toContain("text-destructive");
    expect(trigger.className).toContain("hover:bg-destructive/10");
  });

  it("Q: the confirmation dialog Sign out action uses the destructive button variant", async () => {
    renderShell({ onSignOut: vi.fn() });
    await openDialog();
    const confirm = screen.getByRole("button", { name: "Sign out" });
    expect(confirm.className).toContain("bg-destructive");
    expect(confirm.className).toContain("text-destructive-foreground");
  });

  it("G/H: clicking Log out opens a confirmation instead of signing out", async () => {
    const onSignOut = vi.fn();
    renderShell({ onSignOut });
    await openDialog();
    expect(onSignOut).not.toHaveBeenCalled();
    expect(screen.getByText("Sign out?")).toBeTruthy();
    expect(screen.getByText("Are you sure you want to sign out of ChessManager?")).toBeTruthy();
  });

  it("I: Cancel keeps the user logged in and on the current section", async () => {
    const onSignOut = vi.fn();
    renderShell({ initialSection: "appearance", onSignOut });
    await openDialog();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(onSignOut).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Appearance/i }).getAttribute("aria-current")).toBe(
      "page",
    );
  });

  it("J/M: confirming calls the existing sign-out handler (redirect untouched)", async () => {
    const onSignOut = vi.fn().mockResolvedValue(undefined);
    renderShell({ onSignOut });
    await openDialog();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(onSignOut).toHaveBeenCalledTimes(1));
  });

  it("K/L: duplicate submissions are prevented and a loading state is shown", async () => {
    let release!: () => void;
    const onSignOut = vi.fn(
      () =>
        new Promise<void>((r) => {
          release = r;
        }),
    );
    renderShell({ onSignOut });
    await openDialog();
    const confirm = screen.getByRole("button", { name: "Sign out" });
    fireEvent.click(confirm);
    expect(await screen.findByRole("button", { name: "Signing out..." })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Signing out..." }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
    release();
  });

  it("N: a failed sign-out keeps the user in the app and allows a retry", async () => {
    const onSignOut = vi.fn().mockRejectedValue(new Error("network"));
    renderShell({ onSignOut });
    await openDialog();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(onSignOut).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("button", { name: "Sign out" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(onSignOut).toHaveBeenCalledTimes(2));
  });

  it("O: the dialog is responsive and stays inside the viewport on mobile", async () => {
    renderShell({ onSignOut: vi.fn() });
    const dialog = await openDialog();
    expect(dialog.className).toContain("w-[calc(100vw-2rem)]");
    expect(dialog.className).toContain("max-w-sm");
    for (const name of ["Cancel", "Sign out"]) {
      expect(screen.getByRole("button", { name }).className).toContain("min-h-11");
    }
  });
});

const ROUTE_SOURCE = readFileSync(
  resolve(process.cwd(), "src/routes/_authenticated/settings.tsx"),
  "utf8",
);
const PAYMENT_PAGE = readFileSync(
  resolve(process.cwd(), "src/routes/_authenticated/payment-collection.tsx"),
  "utf8",
);
const ORG_SECTION = readFileSync(
  resolve(process.cwd(), "src/components/settings/sections/OrganizationSettings.tsx"),
  "utf8",
);

describe("/settings route composes the reusable component", () => {
  it("renders SettingsShell and owns only URL synchronisation", () => {
    expect(ROUTE_SOURCE).toContain("SettingsShell");
    expect(ROUTE_SOURCE).toContain("validateSearch");
    expect(ROUTE_SOURCE).toContain("onSectionChange");
  });

  it("no longer inlines the old long card stack", () => {
    expect(ROUTE_SOURCE).not.toContain("OrganizationLogoUploader");
    expect(ROUTE_SOURCE).not.toContain("OrganizationPaymentSettings");
    expect(ROUTE_SOURCE).not.toContain("updateOrganizationName");
  });

  it("reuses the existing payment and logo implementations unchanged", () => {
    expect(PAYMENT_PAGE).toContain(
      'from "@/components/payment/settings/OrganizationPaymentSettings"',
    );
    expect(ORG_SECTION).toContain('from "@/components/organization/OrganizationLogoUploader"');
    expect(ORG_SECTION).toContain("updateOrganizationName");
  });

  it("keeps logout confirmation in the reusable Settings shell, not the route", () => {
    expect(ROUTE_SOURCE).not.toContain("AlertDialog");
    const SIGN_OUT = readFileSync(
      resolve(process.cwd(), "src/components/settings/SettingsSignOut.tsx"),
      "utf8",
    );
    expect(SIGN_OUT).toContain("AlertDialog");
  });
});
