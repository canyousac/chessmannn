// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const state = vi.hoisted(() => ({
  forms: [] as Array<Record<string, unknown>>,
  tournaments: [] as Array<{ id: string }>,
  loading: false,
  error: null as Error | null,
  refetch: vi.fn(),
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: state.forms,
    isLoading: state.loading,
    error: state.error,
    refetch: state.refetch,
  }),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => vi.fn() }));
vi.mock("@/services/registration/registrationWorkspace.functions", () => ({
  listRegistrationForms: vi.fn(),
}));
vi.mock("@/components/registration/builder/useEventTournaments", () => ({
  useEventTournaments: () => ({ tournaments: state.tournaments, isLoading: false }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    search,
    params,
    children,
    ...props
  }: {
    to: string;
    search?: { eventId?: string; tab?: string };
    params?: { id?: string; formId?: string };
    children: React.ReactNode;
  }) => (
    <a
      {...props}
      href={`${to.replace("$id", params?.id ?? "").replace("$formId", params?.formId ?? "")}${search ? `?${new URLSearchParams(search).toString()}` : ""}`}
    >
      {children}
    </a>
  ),
}));

import { EventRegistrationSettingsCard } from "@/components/events/EventRegistrationSettingsCard";

afterEach(() => {
  cleanup();
  state.forms = [];
  state.tournaments = [];
  state.loading = false;
  state.error = null;
  vi.clearAllMocks();
});

describe("Event details registration reference", () => {
  it("shows the supplied empty state with working event-scoped actions", () => {
    render(<EventRegistrationSettingsCard eventId="event-1" />);
    expect(screen.getByText("Next step")).toBeTruthy();
    expect(screen.getByText("0 added")).toBeTruthy();
    expect(screen.getByText("Not created")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Create registration form" }).getAttribute("href"),
    ).toBe("/registrations/new?eventId=event-1");
    expect(
      screen.getByRole("link", { name: "Add tournaments (optional)" }).getAttribute("href"),
    ).toBe("/events/event-1?tab=sections");
  });

  it("uses real tournament counts and keeps draft editing", () => {
    state.tournaments = [{ id: "one" }, { id: "two" }];
    state.forms = [
      {
        id: "draft-1",
        name: "My form",
        target_type: "event",
        target_id: "event-1",
        status: "draft",
        tournament_count: 2,
        registrations: 0,
      },
    ];
    render(<EventRegistrationSettingsCard eventId="event-1" />);
    expect(screen.getByText("2 added")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Manage tournaments" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Continue editing" }).getAttribute("href")).toBe(
      "/registrations/draft-1/form",
    );
    expect(screen.queryByRole("link", { name: "Open registration" })).toBeNull();
  });

  it("excludes forms from other events", () => {
    state.forms = [
      { id: "other", target_type: "event", target_id: "event-2", status: "published" },
    ];
    render(<EventRegistrationSettingsCard eventId="event-1" />);
    expect(screen.getByText("Not created")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Edit registration" })).toBeNull();
  });

  it("reports failed reads instead of falsely claiming no form exists and allows retry", () => {
    state.error = new Error("Unable to load forms");
    render(<EventRegistrationSettingsCard eventId="event-1" />);
    expect(screen.getByText("Unavailable")).toBeTruthy();
    expect(screen.queryByText("Not created")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(state.refetch).toHaveBeenCalledOnce();
  });
});
