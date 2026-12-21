// @vitest-environment jsdom
// Public header appearance controls: one toggle, one panel-owned theme switch.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { PublicResultsHeader } from "@/components/public/PublicResultsHeader";
import { __resetThemeStoreForTests } from "@/hooks/useTheme";

beforeEach(() => {
  __resetThemeStoreForTests();
  window.localStorage.clear();
  // Desktop by default; the mobile case re-defines innerWidth in its own test.
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      media: query,
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  });
});

afterEach(() => {
  cleanup();
  __resetThemeStoreForTests();
  document.documentElement.classList.remove("dark");
});

/** The shared header needs router + query context, exactly as a public page gives it. */
function renderHeader() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const root = createRootRoute({
    component: () => (
      <QueryClientProvider client={queryClient}>
        <PublicResultsHeader appearanceControls />
        <Outlet />
      </QueryClientProvider>
    ),
  });
  const index = createRoute({ getParentRoute: () => root, path: "/", component: () => null });
  const router = createRouter({
    routeTree: root.addChildren([index]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(<RouterProvider router={router} />);
}

const toggleName = "Open appearance menu";
const switchName = "Toggle dark mode";

describe("public standings appearance controls", () => {
  it("opens from the right on desktop, where the toggle sits top-right", async () => {
    renderHeader();
    fireEvent.click(await screen.findByRole("button", { name: toggleName }));
    const panel = await screen.findByRole("dialog", { name: "Appearance" });
    expect(panel.className).toContain("slide-in-from-right");
    expect(panel.className).not.toContain("slide-in-from-left");

    // The ChessManager brand lives inside the panel, starting from the left edge.
    const brand = within(panel).getByLabelText("chessmanager.in");
    const brandRow = brand.parentElement as HTMLElement;
    expect(brandRow.className).toContain("text-left");
    expect(brand.getAttribute("class")).toContain("block");

    // "Appearance" text on the left, the panel toggle on the right, in one bottom row.
    const label = within(panel).getByText("Appearance", { selector: "span" });
    const switchControl = within(panel).getByRole("switch", { name: switchName });
    const toggleWrap = switchControl.closest(".theme-switch-wrap") as HTMLElement;
    expect(toggleWrap.parentElement).toBe(label.parentElement);
    expect(label.parentElement?.className).toContain("border-t");

    fireEvent.click(switchControl);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("blitzing.theme")).toBe("dark");
  });

  it("still opens from the left on mobile, where the toggle leads", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    renderHeader();
    fireEvent.click(await screen.findByRole("button", { name: toggleName }));
    const panel = await screen.findByRole("dialog", { name: "Appearance" });
    expect(panel.className).toContain("slide-in-from-left");
    expect(panel.className).not.toContain("slide-in-from-right");
  });

  it("turns the panel toggle off to go back to light mode", async () => {
    window.localStorage.setItem("blitzing.theme", "dark");
    renderHeader();
    fireEvent.click(await screen.findByRole("button", { name: toggleName }));
    const panel = await screen.findByRole("dialog", { name: "Appearance" });
    const switchControl = within(panel).getByRole("switch", { name: switchName });
    expect((switchControl as HTMLInputElement).checked).toBe(true);
    fireEvent.click(switchControl);
    expect(window.localStorage.getItem("blitzing.theme")).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("keeps the theme switch out of the header, where the panel now owns it", async () => {
    renderHeader();
    fireEvent.click(await screen.findByRole("button", { name: toggleName }));
    const panel = await screen.findByRole("dialog", { name: "Appearance" });
    // The only theme switch is the one inside the panel: the header itself has none.
    expect(within(panel).getByRole("switch", { name: switchName })).toBeTruthy();
    expect(document.body.querySelectorAll('[role="switch"]').length).toBe(1);
  });

  it("renders one header toggle at the trailing edge so desktop sees it top-right", async () => {
    renderHeader();
    const button = await screen.findByRole("button", { name: toggleName });
    expect(screen.getAllByRole("button", { name: toggleName })).toHaveLength(1);
    const row = button.parentElement as HTMLElement;
    expect(row.lastElementChild).toBe(button);
  });
});
