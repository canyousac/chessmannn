// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
afterEach(cleanup);
import { FeedbackBuilder, type FeedbackBuilderValue } from "@/components/feedback/FeedbackBuilder";
import { PublicFeedbackForm } from "@/components/feedback/PublicFeedbackForm";
import {
  DEFAULT_DISPLAY_OPTIONS,
  blockKindOf,
  buildSteps,
  changeFieldKind,
  readDisplayOptions,
  validateFeedbackAnswers,
  validateFeedbackFields,
  type FeedbackField,
} from "@/lib/feedback/fields";
import { FEEDBACK_TEMPLATES, getFeedbackTemplate } from "@/lib/feedback/templates";

vi.mock("@/services/feedback/publicFeedback.functions", () => ({
  submitFeedbackResponse: vi.fn(),
}));

function Harness({ initial, dirty = false }: { initial: FeedbackBuilderValue; dirty?: boolean }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <FeedbackBuilder value={value} onChange={setValue} dirty={dirty} onPreview={() => {}} />
      <output data-testid="state">{JSON.stringify(value)}</output>
    </>
  );
}
const state = () => JSON.parse(screen.getByTestId("state").textContent!) as FeedbackBuilderValue;
const empty: FeedbackBuilderValue = {
  settings: { title: "Feedback" },
  fields: [],
  displayOptions: { ...DEFAULT_DISPLAY_OPTIONS },
};

describe("block picker", () => {
  it.each([
    ["Text", "short_text"],
    ["Choice", "single_choice"],
    ["Rating", "rating"],
    ["Emoji", "emoji"],
    ["Yes / No", "yes_no"],
    ["Section heading", "section_heading"],
  ])("adds a %s block", (label, kind) => {
    render(<Harness initial={empty} />);
    fireEvent.click(screen.getByRole("button", { name: /add new block/i }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: new RegExp(`^${label}`) }));
    const fields = state().fields;
    expect(fields).toHaveLength(1);
    expect(blockKindOf(fields[0])).toBe(kind);
  });
});

describe("question blocks", () => {
  const two: FeedbackBuilderValue = {
    ...empty,
    fields: [
      { key: "a", label: "First", type: "short_text", required: true, config: {} },
      { key: "b", label: "Second", type: "short_text", required: false, config: {} },
    ],
  };

  it("expands and collapses", () => {
    render(<Harness initial={two} />);
    const toggle = screen.getAllByRole("button", { name: /expand question/i })[0];
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: /collapse question/i })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: /collapse question/i }));
    expect(screen.queryByRole("button", { name: /collapse question/i })).toBeNull();
  });

  it("reorders questions", () => {
    render(<Harness initial={two} />);
    fireEvent.click(screen.getAllByRole("button", { name: /move question down/i })[0]);
    expect(state().fields.map((f) => f.key)).toEqual(["b", "a"]);
  });

  it("toggles required", () => {
    render(<Harness initial={two} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Required" })[1]);
    expect(state().fields[1].required).toBe(true);
  });

  it("duplicates a question with a unique key and independent configuration", () => {
    const onChange = vi.fn();
    render(<FeedbackBuilder value={two} onChange={onChange} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "More actions for question 1" }), {
      button: 0,
      ctrlKey: false,
      pointerType: "mouse",
    });
    fireEvent.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    const next = onChange.mock.calls[0][0] as FeedbackBuilderValue;
    expect(next.fields).toHaveLength(3);
    expect(next.fields[1].key).not.toBe("a");
    expect(next.fields[1].label).toBe("First (copy)");
    expect(next.fields[1].required).toBe(true);
    expect(next.fields[1].config).not.toBe(two.fields[0].config);
  });
});

describe("templates", () => {
  it("loads template questions and title", () => {
    render(<Harness initial={empty} />);
    fireEvent.click(screen.getByRole("button", { name: /templates/i }));
    fireEvent.click(screen.getByRole("button", { name: /why players leave/i }));
    expect(state().fields).toHaveLength(3);
    expect(state().settings.title).toBe(getFeedbackTemplate("product_abandonment").title);
  });

  it("warns before replacing unsaved work", () => {
    const edited = { ...empty, fields: getFeedbackTemplate("post_event").fields() };
    render(<Harness initial={edited} dirty />);
    fireEvent.click(screen.getByRole("button", { name: /templates/i }));
    fireEvent.click(screen.getByRole("button", { name: /blank form/i }));
    expect(screen.getByText(/replace your current questions/i)).toBeInTheDocument();
    expect(state().fields).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Replace" }));
    expect(state().fields).toHaveLength(0);
  });

  it("every template is a valid native definition", () => {
    for (const t of FEEDBACK_TEMPLATES.filter((t) => t.id !== "blank")) {
      expect(validateFeedbackFields(t.fields())).toEqual([]);
    }
  });

  it("asks improvement questions as long written answers", () => {
    for (const id of ["post_event", "product_review"] as const) {
      const improve = getFeedbackTemplate(id)
        .fields()
        .find((f) => f.key === "improve");
      expect(improve?.type).toBe("long_text");
    }
  });
});

describe("type changes", () => {
  it("keeps options between choice kinds and resets otherwise", () => {
    const choice: FeedbackField = {
      key: "c",
      label: "Pick",
      type: "single_choice",
      required: true,
      config: { options: ["A", "B"] },
    };
    expect(changeFieldKind(choice, "dropdown").config.options).toEqual(["A", "B"]);
    const emoji = changeFieldKind(choice, "emoji");
    expect(emoji.type).toBe("single_choice");
    expect(emoji.config.display).toBe("emoji");
    expect(changeFieldKind(choice, "rating").config).toEqual({ scale: 5, display: "stars" });
    expect(changeFieldKind(choice, "section_heading").required).toBe(false);
  });
});

describe("emoji answers", () => {
  const emoji: FeedbackField = {
    key: "mood",
    label: "Mood?",
    type: "single_choice",
    required: true,
    config: { options: ["🙂", "😡"], display: "emoji" },
  };
  it("accepts a listed emoji and rejects others", () => {
    expect(validateFeedbackAnswers([emoji], { mood: "🙂" })).toEqual({});
    expect(validateFeedbackAnswers([emoji], { mood: "🐶" }).mood).toBeDefined();
    expect(validateFeedbackAnswers([emoji], {}).mood).toBe("This question is required.");
  });
});

describe("preview rendering", () => {
  const fields: FeedbackField[] = [
    { key: "name", label: "Your thoughts", type: "short_text", required: true, config: {} },
    { key: "rate", label: "Rate us", type: "rating", required: false, config: { scale: 5 } },
  ];
  const form = (display = {}) => ({
    token: "0".repeat(32),
    title: "Preview title",
    description: null,
    thank_you_message: "Cheers",
    is_anonymous: false,
    fields,
    display_options: display,
  });

  it("shows required errors and the thank-you state without submitting", () => {
    render(<PublicFeedbackForm preview form={form()} />);
    fireEvent.click(screen.getByRole("button", { name: /submit feedback/i }));
    expect(screen.getByRole("alert")).toHaveTextContent("This question is required.");
    fireEvent.change(screen.getByLabelText(/your thoughts/i), { target: { value: "Great" } });
    fireEvent.click(screen.getByRole("button", { name: /submit feedback/i }));
    expect(screen.getByText("Cheers")).toBeInTheDocument();
  });

  it("hides the title when display title is off", () => {
    render(<PublicFeedbackForm preview form={form({ displayTitle: false })} />);
    expect(screen.queryByText("Preview title")).toBeNull();
  });

  it("shows one question per step", () => {
    render(<PublicFeedbackForm preview form={form({ oneQuestionPerStep: true })} />);
    expect(screen.queryByText("Rate us")).toBeNull();
    fireEvent.change(screen.getByLabelText(/your thoughts/i), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Rate us")).toBeInTheDocument();
  });

  it("groups headings with the following question", () => {
    const heading: FeedbackField = {
      key: "h",
      label: "Part 1",
      type: "section_heading",
      required: false,
      config: {},
    };
    expect(buildSteps([heading, ...fields]).map((s) => s.map((f) => f.key))).toEqual([
      ["h", "name"],
      ["rate"],
    ]);
  });

  it("defaults missing display options", () => {
    expect(readDisplayOptions(null)).toEqual(DEFAULT_DISPLAY_OPTIONS);
  });
});
