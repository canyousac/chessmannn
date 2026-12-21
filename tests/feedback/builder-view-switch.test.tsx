// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FeedbackBuilder, type FeedbackBuilderValue } from "@/components/feedback/FeedbackBuilder";
import { DEFAULT_DISPLAY_OPTIONS } from "@/lib/feedback/fields";

const draft: FeedbackBuilderValue = {
  settings: { title: "Feedback" },
  fields: [],
  displayOptions: { ...DEFAULT_DISPLAY_OPTIONS },
};

// useIsMobile reads window.innerWidth inside its effect, so the width has to be
// in place before render() flushes that effect.
function atWidth(width: number, run: () => void) {
  const original = window.innerWidth;
  Object.defineProperty(window, "innerWidth", {
    value: width,
    configurable: true,
    writable: true,
  });
  try {
    run();
  } finally {
    Object.defineProperty(window, "innerWidth", {
      value: original,
      configurable: true,
      writable: true,
    });
  }
}

afterEach(cleanup);

describe("builder view switch", () => {
  it("keeps the Edit/Preview switch on wide screens", () => {
    atWidth(1280, () => {
      render(<FeedbackBuilder value={draft} onChange={() => {}} dirty={false} />);
      expect(screen.getByRole("group", { name: "Feedback view" })).toBeInTheDocument();
    });
  });

  it("drops the Edit/Preview switch on phones and stays on the editor", () => {
    atWidth(390, () => {
      render(<FeedbackBuilder value={draft} onChange={() => {}} dirty={false} />);
      expect(screen.queryByRole("group", { name: "Feedback view" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Preview" })).toBeNull();
      // The editor is the only surface, so a stale "preview" can never hide it.
      expect(document.querySelector(".feedback-builder-layout")?.getAttribute("data-side")).toBe(
        "edit",
      );
      expect(screen.getByRole("button", { name: "Templates" })).toBeInTheDocument();
    });
  });
});
