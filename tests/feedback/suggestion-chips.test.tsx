// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FeedbackQuestion } from "@/components/feedback/PublicFeedbackForm";
import { IMPROVEMENT_SUGGESTIONS } from "@/lib/feedback/suggestions";
import type { FeedbackField } from "@/lib/feedback/fields";

const improveField: FeedbackField = {
  key: "improve",
  label: "How can we improve?",
  type: "long_text",
  required: false,
  config: {},
};

describe("FeedbackQuestion improvement suggestions", () => {
  it("shows tappable chips below an improvement long-text question", () => {
    let answer = "";
    const { unmount } = render(
      <FeedbackQuestion
        field={improveField}
        value={answer}
        onChange={(v) => {
          answer = v as string;
        }}
      />,
    );
    const chips = screen.getAllByRole("button");
    expect(chips).toHaveLength(3);
    for (const chip of chips) {
      expect(IMPROVEMENT_SUGGESTIONS).toContain(chip.textContent);
    }
    const tapped = chips[1].textContent ?? "";
    fireEvent.click(chips[1]);
    expect(answer).toBe(tapped);
    // The tapped chip is swapped for a fresh one, never shown twice.
    const after = screen.getAllByRole("button");
    expect(after).toHaveLength(3);
    expect(after.map((c) => c.textContent)).not.toContain(tapped);
    unmount();
  });

  it("does not show chips on other long-text questions", () => {
    render(
      <FeedbackQuestion
        field={{ ...improveField, key: "notes", label: "Anything else?" }}
        value=""
        onChange={() => {}}
      />,
    );
    expect(screen.queryByRole("button")).toBeNull();
  });
});
