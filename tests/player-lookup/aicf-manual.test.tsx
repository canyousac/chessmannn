// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SmartIdentifierField } from "@/components/player-lookup/SmartIdentifierField";
import { lookupPlayerIdentifier } from "@/services/player-lookup/lookup.functions";
import { adapterFor } from "@/services/player-lookup/lookup.server";
import { playerInputSchema } from "@/services/player/players.schema";

vi.mock("@/services/player-lookup/lookup.functions", () => ({
  lookupPlayerIdentifier: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function Field({ initial = "", blocked = false }: { initial?: string; blocked?: boolean }) {
  const [value, setValue] = useState<string | null>(initial);
  return (
    <>
      <label htmlFor="aicf">AICF ID</label>
      <SmartIdentifierField
        provider="aicf"
        id="aicf"
        value={value ?? ""}
        manualEntry={blocked ? "blocked" : "allowed"}
        onValueChange={setValue}
      />
      <output data-testid="value">{value ?? ""}</output>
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

describe("AICF manual-only fallback", () => {
  it("never requests an unavailable provider or confirms a fabricated result", async () => {
    render(wrap(<Field />));
    await userEvent.type(screen.getByRole("textbox", { name: "AICF ID" }), "12345KAR2023");
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(lookupPlayerIdentifier).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByTestId("value").textContent).toBe("12345KAR2023");
  });
  it("retains letter-only manual IDs accepted by the shared schema", async () => {
    render(wrap(<Field />));
    await userEvent.type(screen.getByLabelText("AICF ID"), "ABC");
    expect(screen.getByTestId("value").textContent).toBe("ABC");
    expect(playerInputSchema.parse({ name: "Player", aicf_id: "ABC" }).aicf_id).toBe("ABC");
  });
  it("keeps invalid input for rejection instead of silently saving blank", async () => {
    render(wrap(<Field />));
    await userEvent.type(screen.getByLabelText("AICF ID"), "bad id!");
    expect(screen.getByTestId("value").textContent).toBe("bad id!");
    expect(playerInputSchema.safeParse({ name: "Player", aicf_id: "bad id!" }).success).toBe(false);
  });
  it("clears a manual identifier explicitly", async () => {
    render(wrap(<Field initial="12345KAR2023" />));
    await userEvent.click(screen.getByRole("button", { name: "Clear AICF ID" }));
    expect(screen.getByTestId("value").textContent).toBe("");
    expect((screen.getByLabelText("AICF ID") as HTMLInputElement).value).toBe("");
  });
  it("respects a blocked manual-entry policy", async () => {
    render(wrap(<Field blocked />));
    await userEvent.type(screen.getByLabelText("AICF ID"), "12345KAR2023");
    expect(screen.getByTestId("value").textContent).toBe("");
  });
  it.each(["aicf", "ksca"] as const)(
    "%s unavailable adapter does not read private records",
    async (provider) => {
      const from = vi.fn(() => {
        throw new Error("Must not access player records");
      });
      const response = await adapterFor(provider, { from } as never).search("12345");
      expect(response.status).toBe("unavailable");
      expect("results" in response).toBe(false);
      expect(from).not.toHaveBeenCalled();
    },
  );
  it("still handles a FIDE network failure without applying a result", async () => {
    vi.mocked(lookupPlayerIdentifier).mockRejectedValueOnce(new Error("offline"));
    const selected = vi.fn();
    render(
      wrap(
        <SmartIdentifierField
          provider="fide"
          id="fide"
          value=""
          onValueChange={() => {}}
          onSelect={selected}
        />,
      ),
    );
    await userEvent.type(screen.getByRole("combobox"), "1503014");
    await waitFor(() => expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy());
    expect(selected).not.toHaveBeenCalled();
  });
});
