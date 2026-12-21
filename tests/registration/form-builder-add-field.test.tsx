// @vitest-environment jsdom
// The feedback-style field chooser adds registration fields without changing
// existing questions, and closes after a selection.

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FormBuilder } from "@/components/registration/builder/FormBuilder";
import { addField, type BuilderField } from "@/lib/registration/builder";

afterEach(cleanup);

function twoFields(): readonly BuilderField[] {
  return addField(addField([], "text").fields, "email").fields;
}

describe("FormBuilder add field", () => {
  it("opens the field chooser and adds a field without altering existing fields", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const fields = twoFields();
    render(<FormBuilder fields={fields} onChange={onChange} />);

    await user.click(screen.getByRole("button", { name: /add field/i }));
    const chooser = screen.getByRole("dialog");
    await user.click(within(chooser).getByRole("button", { name: /^Short text$/i }));
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0]?.[0] as readonly BuilderField[];
    expect(next).toHaveLength(fields.length + 1);
    // Existing fields untouched and not duplicated.
    expect(next.slice(0, 2)).toEqual(fields);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
