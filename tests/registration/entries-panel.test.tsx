// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RegistrationEntriesPanel } from "@/components/registration/workspace/RegistrationEntriesPanel";
import type { WorkspaceSubmission } from "@/services/registration/registrationWorkspace.functions";

const entries = [
  {
    id: "child-a",
    full_name: "Alice",
    email: "alice@example.com",
    tournament_name: "Kingsman",
    status: "approved",
    registration_number: null,
    parent: { registration_number: "EVT-001" },
  },
  {
    id: "child-b",
    full_name: "Bob",
    email: null,
    tournament_name: "Open",
    status: "payment_pending",
    registration_number: "OP-002",
    parent: null,
  },
  {
    id: "child-c",
    full_name: "Carol",
    email: null,
    tournament_name: "Kingsman",
    status: "cancelled",
    registration_number: "KIN-003",
    parent: null,
  },
].map((entry) => ({
  form_id: "form",
  form_name: "Form",
  parent_registration_id: null,
  submitted_at: "2026-10-06T10:00:00Z",
  ...entry,
})) as (WorkspaceSubmission & { parent: WorkspaceSubmission | null })[];
const setup = () => {
  const onReview = vi.fn();
  render(
    <RegistrationEntriesPanel
      entries={entries}
      total={3}
      pending={1}
      loading={false}
      error={false}
      fetching={false}
      onRetry={vi.fn()}
      onReview={onReview}
    />,
  );
  return onReview;
};
afterEach(cleanup);
const unassignedEntry = {
  id: "child-d",
  full_name: "Dan",
  email: null,
  tournament_name: null,
  status: "pending",
  registration_number: null,
  parent: null,
  form_id: "form",
  form_name: "Form",
  parent_registration_id: null,
  submitted_at: "2026-10-06T10:00:00Z",
} as WorkspaceSubmission & { parent: WorkspaceSubmission | null };
describe("registration entries display", () => {
  it("filters by tournament without changing the source entries", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Kingsman2" }));
    expect(screen.getAllByRole("button", { name: /^Review / })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Review Bob" })).toBeNull();
    expect(entries).toHaveLength(3);
  });
  it("keeps payment-pending entries in awaiting review", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Awaiting review1" }));
    expect(screen.getAllByRole("button", { name: /^Review / })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Review Bob" })).toBeTruthy();
  });
  it("searches the inherited registration number and opens the child review", () => {
    const onReview = setup();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search entries" }), {
      target: { value: "EVT-001" },
    });
    expect(screen.getAllByRole("button", { name: /^Review / })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Review Alice" }));
    expect(onReview).toHaveBeenCalledWith("child-a");
  });
  it("divides summary colors by tournament and keeps unassigned separate", () => {
    render(
      <RegistrationEntriesPanel
        entries={[...entries, unassignedEntry]}
        total={4}
        pending={1}
        loading={false}
        error={false}
        fetching={false}
        onRetry={vi.fn()}
        onReview={vi.fn()}
      />,
    );
    expect(screen.getByText("Kingsman 2")).toBeTruthy();
    expect(screen.getByText("Open 1")).toBeTruthy();
    expect(screen.getByText("Unassigned 1")).toBeTruthy();
    const tones = new Set(
      [...document.querySelectorAll<HTMLElement>("i[data-tone]")].map((el) => el.dataset.tone),
    );
    expect(tones).toEqual(new Set(["0", "1"]));
    expect(document.querySelector("i.ep-stripe")).toBeTruthy();
    expect(screen.getByText("Unassigned", { selector: ".ep-unassigned" })).toBeTruthy();
  });
});
