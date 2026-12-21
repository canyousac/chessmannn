// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FeedbackResponses } from "@/components/feedback/FeedbackResponses";
import type { FeedbackField } from "@/lib/feedback/fields";

const { rows } = vi.hoisted(() => ({
  rows: [
    { score: "😡", text: "Poor management while boarding players" },
    { score: "🙂", text: "Need to supply water" },
    { score: "🙂", text: "Need to supply water" },
    { score: "🙂", text: "Need to supply water" },
    { score: "🙂", text: "While pairing cheating has taken place." },
    { score: "🙂", text: "Gugg" },
    { score: "😍", text: "Need to improve talking with Parents" },
  ].map(({ score, text }) => ({
    submitted_at: "2026-10-22T04:00:00Z",
    answers: [
      { field_key: "rating", value: score },
      { field_key: "improve", value: text },
    ],
  })),
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: rows, isPending: false, isError: false }),
}));
vi.mock("@/services/feedback/feedbackForms.functions", () => ({
  listFeedbackResponses: vi.fn(),
}));

const fields: FeedbackField[] = [
  {
    key: "rating",
    label: "How would you rate us?",
    type: "single_choice",
    required: true,
    config: { display: "emoji", options: ["😡", "🙁", "😐", "🙂", "😍"] },
  },
  { key: "improve", label: "How can we improve?", type: "long_text", required: false, config: {} },
];

afterEach(cleanup);

function openResponses() {
  Element.prototype.scrollIntoView = vi.fn();
  return render(<FeedbackResponses formId="sample" fields={fields} />);
}

describe("responses reference interactions", () => {
  it("selects a chart rating to show only that participant rating's paired answers, and toggles off", () => {
    const { container } = openResponses();
    fireEvent.click(screen.getByRole("button", { name: "Show answers rated 🙂" }));
    expect(container.querySelectorAll(".fr-it")).toHaveLength(5);
    expect(container.textContent).toContain("While pairing cheating has taken place.");
    expect(container.querySelector(".fr-al")?.textContent).not.toContain("Poor management");
    fireEvent.click(screen.getByRole("button", { name: "Show answers rated 🙂" }));
    expect(container.querySelectorAll(".fr-it")).toHaveLength(7);
  });

  it("sorts paired answers by lowest or highest rating without changing the pairing", () => {
    const { container } = openResponses();
    fireEvent.click(screen.getByRole("button", { name: "Answers", exact: true }));
    expect(container.querySelector(".fr-it")?.textContent).toContain("😡");
    expect(container.querySelector(".fr-it")?.textContent).toContain("Poor management");
    fireEvent.click(screen.getByRole("button", { name: "Highest first" }));
    expect(container.querySelector(".fr-it")?.textContent).toContain("😍");
    expect(container.querySelector(".fr-it")?.textContent).toContain("talking with Parents");
  });

  it("clears a rating filter when opening all answers from the top request", () => {
    const { container } = openResponses();
    fireEvent.click(screen.getByRole("button", { name: "Show answers rated 😡" }));
    expect(container.querySelectorAll(".fr-it")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "View answers" }));
    expect(container.querySelectorAll(".fr-it")).toHaveLength(7);
  });

  it("keeps empty rating columns unavailable", () => {
    openResponses();
    expect(
      (screen.getByRole("button", { name: "Show answers rated 🙁" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Show answers rated 😐" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});
