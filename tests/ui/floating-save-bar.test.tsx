// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FloatingSaveBar } from "@/components/ui/floating-save-bar";

const barCss = readFileSync("src/components/ui/floating-save-bar.css", "utf8");
const globalCss = readFileSync("src/styles.css", "utf8");

describe("floating save bar mobile presentation", () => {
  it("keeps the Save changes label visible on phones like the desktop popup", () => {
    // The ≤560px rule may reorder the save button but must never hide its
    // label or collapse it to an icon-only button.
    expect(barCss).not.toMatch(/\.floating-save-label\s*\{[^}]*display:\s*none/);
    expect(barCss).not.toMatch(/\.floating-save-button\s*\{[^}]*width:\s*44px/);
    expect(barCss).toMatch(/\.floating-save-button\s*\{[^}]*order:\s*2/);
  });

  it("releases the panel entrance transform so the fixed bar stays viewport-pinned", () => {
    // fill-mode both holds a transform after the animation finishes, which
    // turns position:fixed children into panel-relative positioning.
    const utility = globalCss.match(/@utility panel-enter \{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(utility).toMatch(/animation:\s*panel-enter[^;]*backwards;/);
    expect(utility).not.toMatch(/animation:\s*panel-enter[^;]*\bboth\b;/);
  });
});

afterEach(cleanup);

describe("floating save actions", () => {
  it("submits the owning form, while discard only resets the draft", () => {
    const save = vi.fn();
    const discard = vi.fn();
    render(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <FloatingSaveBar onDiscard={discard} />
      </form>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(discard).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("uses the supplied save callback without submitting a surrounding form", () => {
    const submit = vi.fn();
    const save = vi.fn();
    render(
      <form onSubmit={submit}>
        <FloatingSaveBar onDiscard={vi.fn()} onSave={save} />
      </form>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(submit).not.toHaveBeenCalled();
  });

  it("prevents saving while the owner is busy or validation blocks saving", () => {
    const save = vi.fn();
    const { rerender } = render(<FloatingSaveBar onDiscard={vi.fn()} onSave={save} saving />);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    rerender(<FloatingSaveBar onDiscard={vi.fn()} onSave={save} saveDisabled />);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).not.toHaveBeenCalled();
  });
});
