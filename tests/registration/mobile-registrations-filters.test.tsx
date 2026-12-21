// @vitest-environment jsdom
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
} from "@tanstack/react-router";
import { MobileRegistrationsList } from "@/components/registration/mobile/MobileRegistrationsList";

afterEach(() => cleanup());

function renderList(tab: "all" | "published" = "all", onTabChange = vi.fn()) {
  const root = createRootRoute({ component: () => <Outlet /> });
  const index = createRoute({
    getParentRoute: () => root,
    path: "/",
    component: () => (
      <MobileRegistrationsList
        tab={tab}
        chips={[
          { value: "all", label: "All", count: 4 },
          { value: "published", label: "Published", count: 2 },
          { value: "drafts", label: "Drafts", count: 2 },
          { value: "review", label: "Needs review", count: 1 },
        ]}
        onTabChange={onTabChange}
        query=""
        onQueryChange={() => {}}
        loading={false}
        totalCount={4}
        live={[]}
        rest={[]}
        onNew={() => {}}
      />
    ),
  });
  const router = createRouter({
    routeTree: root.addChildren([index]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return { ...render(<RouterProvider router={router} />), onTabChange };
}

describe("mobile registration filters", () => {
  it("keeps the status options inside the filter icon and preserves selection", async () => {
    const { findByRole, queryByRole, onTabChange } = renderList();
    const trigger = await findByRole("button", { name: "Filter registrations" });
    expect(queryByRole("tablist", { name: "Registration filters" })).toBeNull();
    expect(queryByRole("group", { name: "Registration status" })).toBeNull();

    fireEvent.click(trigger);
    const group = await findByRole("group", { name: "Registration status" });
    expect(within(group).getAllByRole("button")).toHaveLength(4);
    expect(within(group).getByRole("button", { name: /All/ }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(within(group).getByRole("button", { name: /Published/ }));
    expect(onTabChange).toHaveBeenCalledWith("published");
  });

  it("indicates an active filter and clears back to All", async () => {
    const { findByRole, onTabChange } = renderList("published");
    const trigger = await findByRole("button", { name: "Filter registrations" });
    expect(trigger.textContent).toContain("1");
    fireEvent.click(trigger);
    const group = await findByRole("group", { name: "Registration status" });
    expect(
      within(group)
        .getByRole("button", { name: /Published/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(await findByRole("button", { name: "Clear filters" }));
    expect(onTabChange).toHaveBeenCalledWith("all");
  });
});
