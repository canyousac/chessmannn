// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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
import { landingSectionHref } from "@/lib/public/landing-sections";

afterEach(() => {
  cleanup();
  __resetThemeStoreForTests();
});

function renderHeader(
  activePage?: "tournaments" | "landing",
  options: { showMarketingNav?: boolean } = {},
) {
  const root = createRootRoute({
    component: () => (
      <>
        <PublicResultsHeader activePage={activePage} showMarketingNav={options.showMarketingNav} />
        <Outlet />
      </>
    ),
  });
  const index = createRoute({
    getParentRoute: () => root,
    path: "/",
    validateSearch: (search: Record<string, unknown>) => ({
      section: typeof search.section === "string" ? search.section : undefined,
    }),
    component: () => null,
  });
  const tournaments = createRoute({
    getParentRoute: () => root,
    path: "/tournaments",
    component: () => null,
  });
  const support = createRoute({
    getParentRoute: () => root,
    path: "/support",
    validateSearch: (search: Record<string, unknown>) => ({
      page: typeof search.page === "string" ? search.page : "help",
    }),
    component: () => null,
  });
  const router = createRouter({
    routeTree: root.addChildren([index, tournaments, support]),
    history: createMemoryHistory({ initialEntries: ["/tournaments"] }),
  });
  return render(<RouterProvider router={router} />);
}

describe("public header navigation", () => {
  it("points discovery links at the landing sections, tournaments and help docs", async () => {
    renderHeader("tournaments");

    expect((await screen.findByRole("link", { name: "Tournaments" })).getAttribute("href")).toBe(
      "/tournaments",
    );
    expect(screen.getByRole("link", { name: "Features" }).getAttribute("href")).toBe(
      landingSectionHref("features"),
    );
    expect(screen.getByRole("link", { name: "How it works" }).getAttribute("href")).toBe(
      landingSectionHref("how"),
    );
    expect(screen.getByRole("link", { name: "Docs" }).getAttribute("href")).toBe(
      "/support?page=help",
    );
    expect(landingSectionHref("features")).toBe("/?section=features#features");
  });

  it("uses in-page section anchors while already on the landing page", async () => {
    renderHeader("landing");
    expect((await screen.findByRole("link", { name: "Features" })).getAttribute("href")).toBe(
      "#features",
    );
    expect(screen.getByRole("link", { name: "How it works" }).getAttribute("href")).toBe("#how");
  });

  it("drops marketing links from the registration header while keeping brand and Tournaments", async () => {
    renderHeader("tournaments", { showMarketingNav: false });

    expect((await screen.findByRole("link", { name: "Tournaments" })).getAttribute("href")).toBe(
      "/tournaments",
    );
    expect(screen.getByRole("link", { name: "ChessManager home" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Features" })).toBeNull();
    expect(screen.queryByRole("link", { name: "How it works" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Docs" })).toBeNull();
  });

  it("uses the registration-only header on event and standalone tournament registration shells", () => {
    const shell = readFileSync(
      resolve(process.cwd(), "src/components/registration/public/RegistrationReferenceShell.tsx"),
      "utf8",
    );
    const status = readFileSync(
      resolve(process.cwd(), "src/components/registration/public/status/StatusConfirmation.tsx"),
      "utf8",
    );
    expect(shell).toContain("<PublicResultsHeader appearanceControls showMarketingNav={false} />");
    expect(status).toContain("<PublicResultsHeader appearanceControls showMarketingNav={false} />");
    // The shared brand header still renders the ChessManager logo.
    const header = readFileSync(
      resolve(process.cwd(), "src/components/public/PublicResultsHeader.tsx"),
      "utf8",
    );
    expect(header).toContain("<ChessManagerLogo");
  });
});
