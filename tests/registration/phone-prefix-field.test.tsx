// @vitest-environment jsdom
// The phone field's fixed "+91" chip: it is never editable, and the caret,
// placeholder and typed digits all start after its divider — so nothing a
// registrant types can land on top of the country code.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RegistrationFormRenderer } from "@/components/registration/RegistrationFormRenderer";
import { normalizeFields } from "@/lib/registration/fieldRegistry";
import { registrationPhonePlaceholder } from "@/lib/registration/phone";
import type { RegistrationFieldDescriptor } from "@/lib/registration/fieldTypes";

// A tournament created before the chip existed still stores the old sample.
const PHONE_FIELD: RegistrationFieldDescriptor = {
  key: "phone",
  label: "Phone",
  type: "phone",
  required: true,
  config: { placeholder: "+91 90000 00000" },
};

function renderPhone() {
  const onChange = vi.fn();
  const view = render(
    <RegistrationFormRenderer
      fields={normalizeFields([PHONE_FIELD])}
      answers={{}}
      onChange={onChange}
    />,
  );
  const input = view.container.querySelector("input");
  const chip = screen.getByText("+91");
  if (!input || !chip) throw new Error("phone field did not render");
  return { ...view, onChange, input, chip };
}

describe("registrationPhonePlaceholder", () => {
  it("drops the country code from a sample saved before the chip existed", () => {
    expect(registrationPhonePlaceholder("+91 90000 00000")).toBe("90000 00000");
    expect(registrationPhonePlaceholder("91 90000 00000")).toBe("90000 00000");
    expect(registrationPhonePlaceholder("00 91 90000 00000")).toBe("90000 00000");
  });

  it("keeps a sample that is already the digits to type", () => {
    expect(registrationPhonePlaceholder("98765 43210")).toBe("98765 43210");
    expect(registrationPhonePlaceholder("9876543210")).toBe("9876543210");
  });

  it("falls back to the 10-digit sample", () => {
    expect(registrationPhonePlaceholder(null)).toBe("90000 00000");
    expect(registrationPhonePlaceholder("   ")).toBe("90000 00000");
    expect(registrationPhonePlaceholder("+91")).toBe("90000 00000");
  });

  it("never shows a country code in the sample", () => {
    for (const raw of ["+91 90000 00000", "91 90000 00000", "+91", ""]) {
      const shown = registrationPhonePlaceholder(raw);
      expect(shown).not.toContain("+");
      expect(shown.replace(/\D/g, "")).toHaveLength(10);
    }
  });
});

describe("phone field +91 chip", () => {
  afterEach(() => cleanup());

  it("renders +91 as a chip that cannot be typed into", () => {
    const { chip, input } = renderPhone();
    expect(chip.tagName).toBe("SPAN");
    expect(chip.textContent).toBe("+91");
    expect(chip.getAttribute("aria-hidden")).toBe("true");
    expect(chip.getAttribute("contenteditable")).toBeNull();
    expect(chip.className).toContain("pointer-events-none");
    expect(chip.className).toContain("select-none");
    expect(input.value).toBe("");
  });

  it("starts the placeholder and caret past the chip's divider", () => {
    const { chip, input } = renderPhone();
    expect(input.getAttribute("placeholder")).toBe("90000 00000");
    const chipWidth = Number.parseFloat(chip.style.width);
    const textInset = Number.parseFloat(input.style.paddingLeft);
    expect(chipWidth).toBe(54);
    // The divider sits on the chip's right edge, so the text has to clear it.
    expect(textInset).toBeGreaterThan(chipWidth);
  });

  it("normalizes every typed or pasted format to the 10-digit answer", () => {
    const { input, onChange } = renderPhone();
    fireEvent.change(input, { target: { value: "91 92212 34567" } });
    expect(onChange).toHaveBeenLastCalledWith("phone", "9221234567");
    fireEvent.change(input, { target: { value: "+91 9221234567" } });
    expect(onChange).toHaveBeenLastCalledWith("phone", "9221234567");
  });
});
