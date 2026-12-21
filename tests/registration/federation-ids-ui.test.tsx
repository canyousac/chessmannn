// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RegistrationFormRenderer } from "@/components/registration/RegistrationFormRenderer";
import { normalizeFields } from "@/lib/registration/fieldRegistry";
import {
  validateRegistrationAnswers,
  type RegistrationAnswers,
} from "@/lib/registration/validation";
import { PlayerFormDialog } from "@/components/players/PlayerFormDialog";

vi.mock("@/services/player-lookup/lookup.functions", () => ({
  lookupPlayerIdentifier: vi.fn(async () => ({ status: "ok", results: [], coverage: "IND" })),
}));
afterEach(cleanup);
const fields = normalizeFields([
  { key: "ids", label: "Player Federation IDs", type: "player_federation_ids", required: false },
]);

function Form() {
  const [answers, setAnswers] = useState<RegistrationAnswers>({});
  return (
    <>
      <RegistrationFormRenderer
        fields={fields}
        answers={answers}
        onChange={(key, value) => setAnswers((previous) => ({ ...previous, [key]: value }))}
      />
      <output data-testid="answer">
        {JSON.stringify(validateRegistrationAnswers(fields, answers))}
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
describe("federation identifier controls", () => {
  it("collects three separate public answers", async () => {
    const user = userEvent.setup();
    render(wrap(<Form />));
    await user.type(screen.getByRole("combobox", { name: "FIDE ID" }), "577037219");
    await user.type(screen.getByLabelText("AICF ID"), "AICF/1234");
    await user.type(screen.getByLabelText("KSCA ID"), "KSCA-1234");
    const result = JSON.parse(screen.getByTestId("answer").textContent ?? "{}");
    expect(result.answers.ids).toEqual({
      fide_id: "577037219",
      aicf_id: "AICF/1234",
      ksca_id: "KSCA-1234",
    });
  });
  it("manual creation submits IDs separately from External ID", async () => {
    const user = userEvent.setup();
    const submit = vi.fn();
    render(wrap(<PlayerFormDialog open onOpenChange={() => {}} clubs={[]} onSubmit={submit} />));
    await user.type(screen.getByLabelText(/^Name/), "Participant");
    await user.type(screen.getByRole("combobox", { name: "FIDE ID" }), "577037219");
    await user.type(screen.getByLabelText("AICF ID"), "AICF/1234");
    await user.type(screen.getByLabelText("KSCA ID"), "KSCA-1234");
    await user.type(screen.getByLabelText("External ID"), "CFC-456");
    await user.click(screen.getByRole("button", { name: "Create", exact: true }));
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({
        fide_id: "577037219",
        aicf_id: "AICF/1234",
        ksca_id: "KSCA-1234",
        external_id: "CFC-456",
      }),
    );
  });
  it("rejects invalid AICF input in player creation instead of discarding it", async () => {
    const user = userEvent.setup();
    const submit = vi.fn();
    render(wrap(<PlayerFormDialog open onOpenChange={() => {}} clubs={[]} onSubmit={submit} />));
    await user.type(screen.getByLabelText(/^Name/), "Participant");
    await user.type(screen.getByLabelText("AICF ID"), "bad id!");
    await user.click(screen.getByRole("button", { name: "Create", exact: true }));
    expect(submit).not.toHaveBeenCalled();
    expect((screen.getByLabelText("AICF ID") as HTMLInputElement).value).toBe("bad id!");
  });
  it("keeps a legacy AICF answer when the field remounts between steps", async () => {
    const user = userEvent.setup();
    const legacy = normalizeFields([
      { key: "aicf_id", label: "AICF ID", type: "text", required: true },
    ]);
    const change = vi.fn();
    const view = render(
      wrap(
        <RegistrationFormRenderer fields={legacy} answers={{ aicf_id: "ABC" }} onChange={change} />,
      ),
    );
    expect((screen.getByRole("textbox", { name: /AICF ID/ }) as HTMLInputElement).value).toBe(
      "ABC",
    );
    await user.clear(screen.getByRole("textbox", { name: /AICF ID/ }));
    await user.type(screen.getByRole("textbox", { name: /AICF ID/ }), "bad id!");
    expect(change).toHaveBeenLastCalledWith("aicf_id", "bad id!");
    view.unmount();
    render(
      wrap(
        <RegistrationFormRenderer fields={legacy} answers={{ aicf_id: "ABC" }} onChange={change} />,
      ),
    );
    expect((screen.getByRole("textbox", { name: /AICF ID/ }) as HTMLInputElement).value).toBe(
      "ABC",
    );
  });
});
