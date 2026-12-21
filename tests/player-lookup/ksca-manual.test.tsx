// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlayerFormDialog } from "@/components/players/PlayerFormDialog";
import { RegistrationFormRenderer } from "@/components/registration/RegistrationFormRenderer";
import { normalizeFields } from "@/lib/registration/fieldRegistry";
import {
  validateRegistrationAnswers,
  type RegistrationAnswers,
} from "@/lib/registration/validation";
import { lookupPlayerIdentifier } from "@/services/player-lookup/lookup.functions";

vi.mock("@/services/player-lookup/lookup.functions", () => ({ lookupPlayerIdentifier: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const fields = normalizeFields([
  {
    key: "ids",
    label: "Player IDs",
    type: "player_federation_ids",
    required: false,
    config: { requiredIds: { ksca_id: true } },
  },
]);
function Form({
  initial = {},
  legacy = false,
}: {
  initial?: RegistrationAnswers;
  legacy?: boolean;
}) {
  const [answers, setAnswers] = useState(initial);
  const activeFields = legacy
    ? normalizeFields([{ key: "ksca_id", label: "KSCA ID", type: "text", required: false }])
    : fields;
  return (
    <>
      <RegistrationFormRenderer
        fields={activeFields}
        answers={answers}
        onChange={(key, value) => setAnswers((previous) => ({ ...previous, [key]: value }))}
      />
      <output data-testid="answers">{JSON.stringify(answers)}</output>
      <output data-testid="validation">
        {JSON.stringify(validateRegistrationAnswers(activeFields, answers))}
      </output>
    </>
  );
}
function wrap(node: React.ReactNode) {
  return (
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {node}
    </QueryClientProvider>
  );
}
describe("KSCA manual entry", () => {
  it("stores only KSCA and satisfies its requirement without contacting a provider", async () => {
    render(wrap(<Form />));
    expect(JSON.parse(screen.getByTestId("validation").textContent ?? "{}").ok).toBe(false);
    await userEvent.type(screen.getByRole("textbox", { name: /KSCA ID/ }), "KSCA-1234");
    await new Promise((resolve) => setTimeout(resolve, 450));
    const result = JSON.parse(screen.getByTestId("validation").textContent ?? "{}");
    expect(result.ok).toBe(true);
    expect(result.answers.ids).toEqual({ ksca_id: "KSCA-1234" });
    expect(lookupPlayerIdentifier).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
  });
  it("preserves invalid KSCA text for public validation", async () => {
    render(wrap(<Form />));
    await userEvent.type(screen.getByRole("textbox", { name: /KSCA ID/ }), "bad id!");
    expect(JSON.parse(screen.getByTestId("answers").textContent ?? "{}").ids.ksca_id).toBe(
      "bad id!",
    );
    expect(JSON.parse(screen.getByTestId("validation").textContent ?? "{}").ok).toBe(false);
  });
  it("restores grouped answers across form steps and clearing does not alter other IDs", async () => {
    const initial = { ids: { ksca_id: "KSCA-1234", aicf_id: "AICF/1234", fide_id: "577037219" } };
    const view = render(wrap(<Form initial={initial} />));
    expect((screen.getByRole("textbox", { name: /KSCA ID/ }) as HTMLInputElement).value).toBe(
      "KSCA-1234",
    );
    view.unmount();
    render(wrap(<Form initial={initial} />));
    await userEvent.click(screen.getByRole("button", { name: "Clear KSCA ID" }));
    expect(JSON.parse(screen.getByTestId("answers").textContent ?? "{}").ids).toEqual({
      ksca_id: null,
      aicf_id: "AICF/1234",
      fide_id: "577037219",
    });
  });
  it("retains a separate legacy standalone KSCA answer", async () => {
    render(wrap(<Form legacy initial={{ ksca_id: "KSCA-1234" }} />));
    await userEvent.clear(screen.getByLabelText("KSCA ID"));
    await userEvent.type(screen.getByLabelText("KSCA ID"), "ABC");
    expect(JSON.parse(screen.getByTestId("answers").textContent ?? "{}")).toEqual({
      ksca_id: "ABC",
    });
  });
  it("allows existing player creation without an optional KSCA ID", async () => {
    const submit = vi.fn();
    render(wrap(<PlayerFormDialog open clubs={[]} onOpenChange={() => {}} onSubmit={submit} />));
    await userEvent.type(screen.getByLabelText(/^Name/), "Existing workflow");
    await userEvent.click(screen.getByRole("button", { name: "Create", exact: true }));
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Existing workflow", ksca_id: null }),
    );
  });
  it("rejects invalid KSCA in Add Player without overwriting the typed value", async () => {
    const submit = vi.fn();
    render(wrap(<PlayerFormDialog open clubs={[]} onOpenChange={() => {}} onSubmit={submit} />));
    await userEvent.type(screen.getByLabelText(/^Name/), "Player");
    await userEvent.type(screen.getByLabelText("KSCA ID"), "bad id!");
    await userEvent.click(screen.getByRole("button", { name: "Create", exact: true }));
    expect(submit).not.toHaveBeenCalled();
    expect((screen.getByLabelText("KSCA ID") as HTMLInputElement).value).toBe("bad id!");
  });
  it("keeps existing forms without federation fields usable without requiring KSCA", async () => {
    const existingFields = normalizeFields([
      { key: "full_name", label: "Name", type: "text", required: true },
    ]);
    const change = vi.fn();
    function ExistingForm() {
      const [answers, setAnswers] = useState<RegistrationAnswers>({});
      return (
        <RegistrationFormRenderer
          fields={existingFields}
          answers={answers}
          onChange={(key, value) => {
            change(key, value);
            setAnswers((previous) => ({ ...previous, [key]: value }));
          }}
        />
      );
    }
    render(wrap(<ExistingForm />));
    await userEvent.type(screen.getByRole("textbox", { name: /Name/ }), "Existing participant");
    expect(change).toHaveBeenLastCalledWith("full_name", "Existing participant");
    const result = validateRegistrationAnswers(existingFields, {
      full_name: "Existing participant",
    });
    expect(result.ok).toBe(true);
    expect(result.answers).toEqual({ full_name: "Existing participant" });
    expect(screen.queryByRole("textbox", { name: /KSCA ID/ })).toBeNull();
  });
});
