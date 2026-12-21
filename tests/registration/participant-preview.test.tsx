// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RegistrationPreview } from "@/components/registration/RegistrationPreview";
import { RegistrationBuilderPanel } from "@/components/registration/center/RegistrationBuilderPanel";
import type { RegistrationFormEditor } from "@/components/registration/center/useRegistrationFormEditor";
import { createBuilderField, updateField } from "@/lib/registration/builder";

afterEach(cleanup);

const fields = [
  createBuilderField("text", [], { label: "Full name", key: "full_name", required: true }),
];

describe("Registration participant preview", () => {
  it("validates locally and restart clears answers and validation", async () => {
    const user = userEvent.setup();
    render(<RegistrationPreview fields={fields} title="Club registration" />);
    await user.click(screen.getByRole("button", { name: "Test validation" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: /Full name/ }), "Sample Player");
    await user.click(screen.getByRole("button", { name: "Test validation" }));
    expect(screen.getByRole("status")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Restart" }));
    expect(screen.getByRole("textbox", { name: /Full name/ })).toHaveValue("");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("updates preview fields without losing local answers or marking the draft dirty", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<RegistrationPreview fields={fields} />);
    await user.type(screen.getByRole("textbox", { name: /Full name/ }), "Sample Player");
    const next = updateField(fields, fields[0].id, { label: "Player name" });
    rerender(<RegistrationPreview fields={next} />);
    expect(screen.getByRole("textbox", { name: /Player name/ })).toHaveValue("Sample Player");
    expect(next).toEqual([{ ...fields[0], label: "Player name" }]);
  });

  it("preserves answers across Edit/Preview and never saves or changes draft fields", async () => {
    const user = userEvent.setup();
    const setFields = vi.fn();
    const save = vi.fn();
    function Workspace() {
      const [draftFields] = useState(fields);
      const editor = {
        fields: draftFields,
        validation: { ok: true, issues: [] },
        paymentHint: null,
        settings: { name: "Club registration" },
        setFields,
        save,
      } as unknown as RegistrationFormEditor;
      return <RegistrationBuilderPanel editor={editor} onOpenPaymentSettings={vi.fn()} />;
    }
    render(<Workspace />);
    await user.click(screen.getByRole("button", { name: "Preview", exact: true }));
    await user.type(screen.getByRole("textbox", { name: /Full name/ }), "Sample Player");
    await user.click(screen.getByRole("button", { name: "Edit", exact: true }));
    await user.click(screen.getByRole("button", { name: "Preview", exact: true }));
    expect(screen.getByRole("textbox", { name: /Full name/ })).toHaveValue("Sample Player");
    await user.click(screen.getByRole("button", { name: "Restart" }));
    expect(setFields).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
});
