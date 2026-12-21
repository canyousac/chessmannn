// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { RegistrationFormRenderer } from "@/components/registration/RegistrationFormRenderer";
import { useRegistrationAnswers } from "@/components/registration/useRegistrationAnswers";
import { normalizeFields } from "@/lib/registration/fieldRegistry";
import { validateRegistrationAnswers } from "@/lib/registration/validation";

const FIELDS = normalizeFields([
  {
    key: "league_code",
    label: "FIDE ID",
    type: "text",
    required: true,
    config: { defaultValue: "NA", pattern: "^(?:NA|[0-9]+)$" },
  },
]);

function ControlledRegistrationForm() {
  const { answers, handleChange } = useRegistrationAnswers(FIELDS);
  const validation = validateRegistrationAnswers(FIELDS, answers);

  return (
    <>
      <RegistrationFormRenderer fields={FIELDS} answers={answers} onChange={handleChange} />
      <output data-testid="answers">{JSON.stringify(answers)}</output>
      <output data-testid="validation">{validation.ok ? "valid" : "invalid"}</output>
    </>
  );
}

describe("registration answer state", () => {
  afterEach(() => cleanup());

  it("initializes defaults and keeps the controlled input and keyed answer synchronized", () => {
    render(<ControlledRegistrationForm />);

    const input = screen.getByRole("textbox", { name: "FIDE ID" }) as HTMLInputElement;
    expect(input.value).toBe("NA");
    expect(screen.getByTestId("answers").textContent).toBe('{"league_code":"NA"}');
    expect(screen.getByTestId("validation").textContent).toBe("valid");

    fireEvent.change(input, { target: { value: "12345678" } });
    expect(input.value).toBe("12345678");
    expect(screen.getByTestId("answers").textContent).toBe('{"league_code":"12345678"}');
    expect(screen.getByTestId("validation").textContent).toBe("valid");

    fireEvent.change(input, { target: { value: "" } });
    expect(input.value).toBe("");
    expect(screen.getByTestId("answers").textContent).toBe('{"league_code":""}');
    expect(screen.getByTestId("validation").textContent).toBe("invalid");
  });
});
