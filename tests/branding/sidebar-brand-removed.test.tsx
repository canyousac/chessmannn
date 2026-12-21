// @vitest-environment jsdom
// Sidebar no longer carries the product brand lockup at the bottom.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { SidebarContents } from "@/components/layout/WorkspaceSidebar";
import { SIDEBAR_COLLAPSED_WIDTH } from "@/hooks/useWorkspaceSidebar";

afterEach(() => cleanup());

function renderSidebar(collapsed: boolean) {
  const root = createRootRoute({});
  const route = createRoute({
    getParentRoute: () => root,
    path: "/",
    component: () => <SidebarContents collapsed={collapsed} organizationName="Test Academy" />,
  });
  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(<RouterProvider router={router} />);
}

function renderSidebarAtSettings() {
  const root = createRootRoute({
    component: () => <SidebarContents collapsed={false} organizationName="Test Academy" />,
  });
  const route = createRoute({
    getParentRoute: () => root,
    path: "/settings",
    component: () => null,
  });
  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ["/settings"] }),
  });
  return render(<RouterProvider router={router} />);
}

describe("workspace sidebar branding", () => {
  it("renders the organization nav and account nav when expanded", async () => {
    const rendered = renderSidebar(false);
    await rendered.findByLabelText("Organization");
    await rendered.findByLabelText("Account");
    await rendered.findByLabelText("Settings");
  });

  it("renders no chessmanager.in lockup when expanded", async () => {
    const rendered = renderSidebar(false);
    await rendered.findByLabelText("Organization");
    expect(rendered.container.querySelector('[aria-label="chessmanager.in"]')).toBeNull();
  });

  it("renders no chessmanager.in lockup when collapsed", async () => {
    const rendered = renderSidebar(true);
    await rendered.findByLabelText("Organization");
    expect(rendered.container.querySelector('[aria-label="chessmanager.in"]')).toBeNull();
  });

  it("highlights only the selected duotone icon without an icon background", async () => {
    const rendered = renderSidebarAtSettings();
    const settingsLink = await rendered.findByLabelText("Settings");
    const iconTile = settingsLink.querySelector("[data-nav-icon]");

    expect(settingsLink.getAttribute("aria-current")).toBe("page");
    expect(iconTile?.className).toContain("rounded-lg");
    expect(settingsLink.className).toContain("data-nav-icon");
    expect(settingsLink.className).toContain("text-sidebar-selected-icon");
    expect(settingsLink.className).not.toContain("bg-sidebar-selected");
  });

  it("keeps section-label space reserved while collapsed", async () => {
    const rendered = renderSidebar(true);
    const organizationLabel = await rendered.findByText("Organization");
    const organizationNav = rendered.getByLabelText("Organization");
    const accountNav = rendered.getByLabelText("Account");

    expect(organizationLabel.className).toContain("invisible");
    expect(organizationLabel.getAttribute("aria-hidden")).toBe("true");
    expect(organizationNav.className).toContain("overflow-x-hidden");
    expect(accountNav.className).toContain("overflow-x-hidden");
  });

  it("uses a compact ChatGPT-width collapsed rail", () => {
    expect(SIDEBAR_COLLAPSED_WIDTH).toBe(52);
  });

  it("places Payments after the Admin navigation and before Account", async () => {
    const root = createRootRoute({});
    const route = createRoute({
      getParentRoute: () => root,
      path: "/",
      component: () => (
        <SidebarContents collapsed={false} organizationName="Test Academy" showAdmin />
      ),
    });
    const router = createRouter({
      routeTree: root.addChildren([route]),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    const rendered = render(<RouterProvider router={router} />);
    const admin = await rendered.findByLabelText("Staff & Arbiters");
    const payments = rendered.getByLabelText("Payments");
    const account = rendered.getByLabelText("Account");

    expect(admin.compareDocumentPosition(payments) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      payments.compareDocumentPosition(account) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("uses a softer duotone color for hover than for selection", async () => {
    const rendered = renderSidebarAtSettings();
    const settingsLink = await rendered.findByLabelText("Settings");
    const iconTile = settingsLink.querySelector("[data-nav-icon]");

    expect(iconTile?.className).toContain("group-hover/nav-item:text-sidebar-hover-icon");
    expect(settingsLink.className).toContain("group-hover/nav-item:text-sidebar-selected-icon");
  });
});
