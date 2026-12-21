// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PublicFeedbackForm } from "@/components/feedback/PublicFeedbackForm";
import { defaultFeedbackFields } from "@/lib/feedback/fields";
import { markFeedbackSubmitted } from "@/lib/feedback/submitted";

vi.mock("@/services/feedback/publicFeedback.functions", () => ({
  submitFeedbackResponse: vi.fn(),
}));

const form = {
  token: "b".repeat(32),
  title: "Event feedback",
  description: null,
  thank_you_message: "Recorded",
  is_anonymous: true,
  fields: defaultFeedbackFields(),
};

afterEach(cleanup);
beforeEach(() => window.localStorage.clear());

describe("shared feedback link after submitting", () => {
  it("shows the already-submitted state instead of the questions", () => {
    markFeedbackSubmitted(form.token);
    render(<PublicFeedbackForm form={form} />);
    expect(
      screen.getByText("You've already shared your feedback for this form."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit feedback" })).toBeNull();
  });

  it("still shows the questions for a form this browser has not submitted", () => {
    markFeedbackSubmitted("c".repeat(32));
    render(<PublicFeedbackForm form={form} />);
    expect(screen.getByRole("button", { name: "Submit feedback" })).toBeInTheDocument();
  });
});
